import fs from "node:fs"
import { expect, test, type APIRequestContext } from "@playwright/test"
import {
  apiLogin,
  authHeaders,
  E2E_ADMIN_PASSWORD,
  E2E_ADMIN_USERNAME,
  E2E_DISPATCHER_PASSWORD,
  E2E_DISPATCHER_USERNAME,
  E2E_READER_PASSWORD,
  E2E_READER_USERNAME,
  ensureUser,
  loginViaUi,
} from "./helpers/auth"

const CSV_HEADER =
  "group_name,teacher_email,subject_code,classroom_building,classroom_room,day_of_week,slot_number,lesson_type,parity,specific_date"
const IMPORT_SLOTS = new Set([4, 5, 6])

function makeCsv(rows: string[]): { name: string; mimeType: string; buffer: Buffer } {
  return {
    name: "schedule_import.csv",
    mimeType: "text/csv",
    buffer: Buffer.from([CSV_HEADER, ...rows].join("\n") + "\n", "utf-8"),
  }
}

async function listFridayImportLessons(request: APIRequestContext, token: string) {
  const res = await request.get("/api/v1/lessons/?limit=500", { headers: authHeaders(token) })
  if (!res.ok()) return []
  const lessons = (await res.json()) as Array<{
    id: number
    time_slot: { day_of_week: number; slot_number: number } | null
  }>
  return lessons.filter(
    (l) => l.time_slot?.day_of_week === 5 && IMPORT_SLOTS.has(l.time_slot.slot_number),
  )
}

async function cleanupFridayImportSlots(request: APIRequestContext, token: string) {
  const headers = authHeaders(token)
  for (const lesson of await listFridayImportLessons(request, token)) {
    await request.delete(`/api/v1/lessons/${lesson.id}`, { headers })
  }
}

async function occupyFridaySlotFour(request: APIRequestContext, token: string) {
  const headers = authHeaders(token)
  const [groups, teachers, subjects, classrooms, slots] = await Promise.all([
    request.get("/api/v1/groups/?limit=100", { headers }).then((r) => r.json()),
    request.get("/api/v1/teachers/?limit=100", { headers }).then((r) => r.json()),
    request.get("/api/v1/subjects/?limit=100", { headers }).then((r) => r.json()),
    request.get("/api/v1/classrooms/?limit=100", { headers }).then((r) => r.json()),
    request.get("/api/v1/time-slots/?limit=100", { headers }).then((r) => r.json()),
  ])
  const group = (groups as Array<{ id: number; name: string }>).find((g) => g.name === "Б05-401")!
  const teacher = (teachers as Array<{ id: number; email: string }>).find(
    (t) => t.email === "s.ivanov@phystech.edu",
  )!
  const subject = (subjects as Array<{ id: number; code: string | null }>).find(
    (s) => s.code === "SE-301",
  )!
  const room = (classrooms as Array<{ id: number; building: string; room_number: string }>).find(
    (c) => c.building === "Главный корпус" && c.room_number === "115",
  )!
  const slot = (slots as Array<{ id: number; day_of_week: number; slot_number: number }>).find(
    (s) => s.day_of_week === 5 && s.slot_number === 4,
  )!
  const res = await request.post("/api/v1/lessons/", {
    headers,
    data: {
      group_id: group.id,
      teacher_id: teacher.id,
      subject_id: subject.id,
      classroom_id: room.id,
      time_slot_id: slot.id,
      lesson_type: "LECTURE",
      parity: "ALWAYS",
    },
  })
  expect(res.ok(), `Failed to occupy Friday slot 4: HTTP ${res.status()}`).toBeTruthy()
}

test.describe("Сценарий 7 — Массовый импорт расписания из CSV", () => {
  test.beforeEach(async ({ request }) => {
    const adminToken = await apiLogin(request, E2E_ADMIN_USERNAME, E2E_ADMIN_PASSWORD)
    await ensureUser(request, adminToken, {
      username: E2E_DISPATCHER_USERNAME,
      password: E2E_DISPATCHER_PASSWORD,
      role: "dispatcher",
    })
    await ensureUser(request, adminToken, {
      username: E2E_READER_USERNAME,
      password: E2E_READER_PASSWORD,
      role: "reader",
    })
    await cleanupFridayImportSlots(request, adminToken)
  })

  test.afterEach(async ({ request }) => {
    const adminToken = await apiLogin(request, E2E_ADMIN_USERNAME, E2E_ADMIN_PASSWORD)
    await cleanupFridayImportSlots(request, adminToken)
  })

  test("диспетчер скачивает шаблон, исправляет ошибочный CSV, подтверждает импорт и видит занятия в сетке", async ({
    page,
  }) => {
    await loginViaUi(page, E2E_DISPATCHER_USERNAME, E2E_DISPATCHER_PASSWORD, "/schedule")
    await page.locator("main").getByRole("link", { name: "Импорт CSV", exact: true }).click()
    await expect(page).toHaveURL(/\/import$/)
    await expect(
      page.getByRole("heading", { name: "Импорт расписания из CSV", exact: true }),
    ).toBeVisible()

    const templateDownload = page.waitForEvent("download")
    await page.getByRole("button", { name: "Скачать шаблон CSV", exact: true }).click()
    const download = await templateDownload
    expect(download.suggestedFilename()).toBe("schedule_import_template.csv")
    const templatePath = await download.path()
    expect(fs.readFileSync(templatePath!, "utf-8")).toContain("group_name,teacher_email,subject_code")

    const fileInput = page.getByLabel("CSV-файл с расписанием")
    await fileInput.setInputFiles(
      makeCsv(["Б99-999,s.ivanov@phystech.edu,SE-301,Главный корпус,115,5,5,SEMINAR,ALWAYS,2026-02-30"]),
    )

    const previewTable = page.getByRole("table", { name: "Предпросмотр импорта CSV" })
    await expect(previewTable).toBeVisible()
    await expect(previewTable).toContainText("учебная группа не найдена")
    await expect(previewTable).toContainText("некорректная дата")
    await expect(page.getByRole("button", { name: "Подтвердить импорт", exact: true })).toBeDisabled()

    await fileInput.setInputFiles(
      makeCsv([
        "Б05-401,s.ivanov@phystech.edu,SE-301,Главный корпус,115,5,5,SEMINAR,ALWAYS,",
        "Б05-301,o.popova@phystech.edu,MATH-201,УЛК,312,5,6,LECTURE,ALWAYS,",
      ]),
    )
    await expect(page.getByText("Корректных: 2")).toBeVisible()
    await expect(page.getByText("С ошибками: 0")).toBeVisible()

    const confirmBtn = page.getByRole("button", { name: "Подтвердить импорт", exact: true })
    await expect(confirmBtn).toBeEnabled()
    await confirmBtn.click()

    await expect(page.getByRole("heading", { name: "Импорт завершён", exact: true })).toBeVisible()
    await expect(page.getByText("Добавлено занятий: 2")).toBeVisible()

    await page.getByRole("link", { name: "Открыть сетку расписания", exact: true }).click()
    await expect(page).toHaveURL(/\/schedule$/)
    await page.getByRole("combobox", { name: "Академическая группа", exact: true }).click()
    await page.getByRole("option", { name: "Б05-401", exact: true }).click()
    const scheduleTable = page.getByRole("table", { name: "Расписание по дням и парам" })
    await expect(
      scheduleTable.getByRole("heading", { name: "Процесс разработки и DevOps", exact: true }),
    ).toBeVisible()
    await expect(scheduleTable.getByText("15:30–16:55")).toBeVisible()
  })

  test("конфликт после предпросмотра (409) и восстановление после потери соединения без дубликатов", async ({
    page,
    request,
  }) => {
    const adminToken = await apiLogin(request, E2E_ADMIN_USERNAME, E2E_ADMIN_PASSWORD)
    await loginViaUi(page, E2E_DISPATCHER_USERNAME, E2E_DISPATCHER_PASSWORD, "/import")

    const fileInput = page.getByLabel("CSV-файл с расписанием")
    const slotFourCsv = makeCsv([
      "Б05-401,s.ivanov@phystech.edu,SE-301,Главный корпус,115,5,4,LECTURE,ALWAYS,",
    ])
    await fileInput.setInputFiles(slotFourCsv)
    const confirmBtn = page.getByRole("button", { name: "Подтвердить импорт", exact: true })
    await expect(confirmBtn).toBeEnabled()

    await occupyFridaySlotFour(request, adminToken)
    await confirmBtn.click()

    await expect(page.getByRole("alert")).toContainText("Не удалось подтвердить импорт")
    await expect(page.getByRole("table", { name: "Предпросмотр импорта CSV" })).toContainText(
      "учебная группа уже занята",
    )
    await expect(page.getByRole("heading", { name: "Импорт завершён", exact: true })).toHaveCount(0)
    await expect(confirmBtn).toBeDisabled()

    await cleanupFridayImportSlots(request, adminToken)
    await fileInput.setInputFiles(slotFourCsv)
    await expect(confirmBtn).toBeEnabled()

    let dropped = false
    await page.route("**/api/v1/schedule/import/*/confirm", async (route) => {
      if (!dropped) {
        dropped = true
        await route.fetch()
        await route.abort("failed")
        return
      }
      await route.continue()
    })

    await confirmBtn.click()
    await expect(page.getByRole("alert")).toContainText("Связь с сервером прервалась")

    await page.getByRole("button", { name: "Проверить статус импорта", exact: true }).click()
    await expect(
      page.getByRole("heading", { name: "Импорт уже был выполнен", exact: true }),
    ).toBeVisible()
    await expect(page.getByText("Добавлено занятий: 1")).toBeVisible()
    expect(await listFridayImportLessons(request, adminToken)).toHaveLength(1)
  })

  test("читатель не видит вход в импорт CSV и получает 403 при прямом переходе на /import", async ({
    page,
  }) => {
    await loginViaUi(page, E2E_READER_USERNAME, E2E_READER_PASSWORD, "/schedule")
    await expect(
      page.getByRole("heading", { name: "Сетка расписания", exact: true }),
    ).toBeVisible()
    await expect(page.getByRole("link", { name: "Импорт CSV", exact: true })).toHaveCount(0)

    await page.goto("/import")
    await expect(page.getByRole("alert")).toContainText("Ошибка 403")
    await expect(page.getByRole("heading", { name: "Доступ запрещён", exact: true })).toBeVisible()
  })
})
