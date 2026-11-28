import { expect, test } from "@playwright/test"
import {
  apiLogin,
  E2E_ADMIN_PASSWORD,
  E2E_ADMIN_USERNAME,
  E2E_DISPATCHER_PASSWORD,
  E2E_DISPATCHER_USERNAME,
  E2E_READER_PASSWORD,
  E2E_READER_USERNAME,
  ensureUser,
  loginViaUi,
} from "./helpers/auth"

test.describe("Сценарий 8 — Показ и копирование X-Request-ID при ошибке API", () => {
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
  })

  test("при 409 Conflict показывает X-Request-ID из заголовка ответа и копирует точное значение", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await loginViaUi(page, E2E_DISPATCHER_USERNAME, E2E_DISPATCHER_PASSWORD, "/schedule")
    await expect(
      page.getByRole("heading", { name: "Сетка расписания", exact: true }),
    ).toBeVisible()

    await page.getByRole("button", { name: "Добавить занятие", exact: true }).click()
    const dialog = page.getByRole("dialog")
    await expect(dialog).toBeVisible()

    await dialog.getByLabel("Дисциплина").selectOption({ label: "Математический анализ" })
    await dialog.getByLabel("Учебная группа").selectOption({ label: "Б05-401" })
    await dialog.getByLabel("Преподаватель").selectOption({ label: "Иванов Сергей Петрович" })
    await dialog.getByLabel("Аудитория").selectOption({ label: "Главный корпус · 115 (150 мест)" })
    await dialog
      .getByLabel("Временной слот")
      .selectOption({ label: "Понедельник · 1 пара (09:00–10:25)" })

    const responsePromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/lessons/") && res.request().method() === "POST",
    )
    await dialog.getByRole("button", { name: "Сохранить", exact: true }).click()
    const response = await responsePromise
    expect(response.status()).toBe(409)
    const serverRequestId = response.headers()["x-request-id"]
    expect(serverRequestId).toBeTruthy()

    await expect(dialog.getByRole("alert")).toContainText("Обнаружена коллизия расписания")
    await expect(dialog.getByTestId("error-request-id")).toHaveText(serverRequestId)

    const copyBtn = dialog.getByRole("button", { name: "Копировать код запроса", exact: true })
    await copyBtn.click()
    await expect(copyBtn).toContainText("Скопировано")
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(serverRequestId)
  })

  test("при 5xx с X-Request-ID копирует код, а без заголовка показывает ошибку без выдуманного ID", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"])
    await loginViaUi(page, E2E_DISPATCHER_USERNAME, E2E_DISPATCHER_PASSWORD, "/schedule")
    await expect(page.getByRole("button", { name: "Обновить", exact: true })).toBeEnabled()

    await page.route("**/api/v1/lessons/", (route) =>
      route.fulfill({
        status: 500,
        headers: { "X-Request-ID": "e2e-500-req-42" },
        json: { detail: "Internal server error" },
      }),
    )
    await page.getByRole("button", { name: "Обновить", exact: true }).click()

    await expect(page.getByRole("alert")).toContainText("Ошибка сервера (500)")
    await expect(page.getByTestId("error-request-id")).toHaveText("e2e-500-req-42")
    await page.getByRole("button", { name: "Копировать код запроса", exact: true }).click()
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("e2e-500-req-42")

    await page.route("**/api/v1/lessons/", (route) =>
      route.fulfill({
        status: 503,
        json: { detail: "Service unavailable" },
      }),
    )
    await page.getByRole("button", { name: "Повторить", exact: true }).click()

    await expect(page.getByRole("alert")).toContainText("Сервис временно недоступен")
    await expect(page.getByTestId("error-request-id")).toHaveCount(0)
    await expect(page.getByRole("button", { name: "Копировать код запроса" })).toHaveCount(0)
  })

  test("сохраняется существующая обработка 401, 403 и 422", async ({ page }) => {
    await page.goto("/login")
    await page.getByLabel("Логин").fill(E2E_ADMIN_USERNAME)
    await page.getByLabel("Пароль").fill("WrongPassword123!")
    const loginResPromise = page.waitForResponse(
      (res) => res.url().includes("/api/v1/auth/login") && res.request().method() === "POST",
    )
    await page.getByRole("button", { name: "Войти", exact: true }).click()
    const loginRes = await loginResPromise
    expect(loginRes.status()).toBe(401)
    const loginRequestId = loginRes.headers()["x-request-id"]
    expect(loginRequestId).toBeTruthy()
    await expect(page.getByRole("alert")).toContainText("Неверный логин или пароль")
    await expect(page.getByTestId("error-request-id")).toHaveText(loginRequestId)

    await loginViaUi(page, E2E_READER_USERNAME, E2E_READER_PASSWORD, "/schedule")
    await page.goto("/users")
    await expect(page.getByRole("alert")).toContainText("Ошибка 403")
    await expect(page.getByRole("heading", { name: "Доступ запрещён", exact: true })).toBeVisible()

    await page.getByRole("button", { name: "Выйти", exact: true }).click()
    await loginViaUi(page, E2E_DISPATCHER_USERNAME, E2E_DISPATCHER_PASSWORD, "/groups")
    await page.getByRole("button", { name: "Добавить группу", exact: true }).click()
    const dialog = page.getByRole("dialog")

    await page.route("**/api/v1/groups/", (route) => {
      if (route.request().method() === "POST") {
        return route.fulfill({
          status: 422,
          headers: { "X-Request-ID": "e2e-422-req-7" },
          json: {
            detail: [{ loc: ["body", "faculty"], msg: "Недопустимый факультет", type: "value_error" }],
          },
        })
      }
      return route.continue()
    })

    await dialog.getByLabel("Шифр группы").fill("Б05-888")
    await dialog.getByLabel("Факультет").fill("ФПМИ")
    await dialog.getByLabel("Курс").fill("2")
    await dialog.getByLabel("Количество студентов").fill("20")
    await dialog.getByRole("button", { name: "Сохранить", exact: true }).click()

    await expect(dialog.getByText("Недопустимый факультет")).toBeVisible()
    await expect(dialog.getByRole("alert")).toContainText("Проверь значения полей формы.")
    await expect(dialog.getByTestId("error-request-id")).toHaveText("e2e-422-req-7")
  })
})
