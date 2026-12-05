import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockAuth, mockRedirect, mockHeadersGet, mockStripeCreate } = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockRedirect: vi.fn(),
  mockHeadersGet: vi.fn(),
  mockStripeCreate: vi.fn(),
}));

vi.mock("@clerk/nextjs/server", () => ({
  auth: mockAuth,
}));

vi.mock("next/navigation", () => ({
  redirect: mockRedirect,
}));

vi.mock("next/headers", () => ({
  headers: vi.fn(async () => ({
    get: mockHeadersGet,
  })),
}));

vi.mock("stripe", () => {
  return {
    default: class MockStripe {
      checkout = {
        sessions: {
          create: mockStripeCreate,
        },
      };
    },
  };
});

import { purchaseLessons } from "@/app/payment/actions";

function createFormData(lessons: string): FormData {
  const formData = new FormData();
  formData.set("lessons", lessons);
  return formData;
}

describe("purchaseLessons", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ userId: "user_123" });
    mockHeadersGet.mockReturnValue("http://localhost:3000");
    mockStripeCreate.mockResolvedValue({ url: "https://checkout.stripe.com/session_123" });
  });

  it("throws 'Not authorized' when user is not logged in", async () => {
    mockAuth.mockResolvedValue({ userId: null });

    await expect(purchaseLessons(createFormData("3"))).rejects.toThrow("Not authorized");
    expect(mockStripeCreate).not.toHaveBeenCalled();
  });

  it.each(["0", "-3"])("throws 'Invalid lessons amount' for zero or negative input (%s)", async (lessons) => {
    await expect(purchaseLessons(createFormData(lessons))).rejects.toThrow("Invalid lessons amount");
    expect(mockStripeCreate).not.toHaveBeenCalled();
  });

  it.each(["abc", ""])("throws 'Invalid lessons amount' for non-numeric or empty input (%s)", async (lessons) => {
    await expect(purchaseLessons(createFormData(lessons))).rejects.toThrow("Invalid lessons amount");
    expect(mockStripeCreate).not.toHaveBeenCalled();
  });

  it("uses standard price (3600 cents / $36) for 1–4 lessons", async () => {
    await purchaseLessons(createFormData("3"));

    expect(mockStripeCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        client_reference_id: "user_123",
        metadata: { lessons: "3" },
        line_items: [
          expect.objectContaining({
            quantity: 3,
            price_data: expect.objectContaining({
              unit_amount: 3600,
            }),
          }),
        ],
      })
    );
  });

  it("uses discount price (3500 cents / $35) for 5+ lessons", async () => {
    await purchaseLessons(createFormData("5"));

    expect(mockStripeCreate).toHaveBeenCalledWith(
      expect.objectContaining({
        client_reference_id: "user_123",
        metadata: { lessons: "5" },
        line_items: [
          expect.objectContaining({
            quantity: 5,
            price_data: expect.objectContaining({
              unit_amount: 3500,
            }),
          }),
        ],
      })
    );
  });

  it("redirects to the Stripe checkout session URL", async () => {
    mockStripeCreate.mockResolvedValue({ url: "https://checkout.stripe.com/pay/cs_test_abc" });

    await purchaseLessons(createFormData("2"));

    expect(mockRedirect).toHaveBeenCalledWith("https://checkout.stripe.com/pay/cs_test_abc");
  });
});

