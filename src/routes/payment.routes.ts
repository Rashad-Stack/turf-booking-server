import { Router } from "express";
import Stripe from "stripe";
import z from "zod";
import prisma from "../lib/prisma";
import { AuthRequest, requireRole, verifyToken } from "../middleware/auth";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY as string);

const router = Router();

// POST /checkout/:bookingId — create a Stripe Checkout session
router.post(
  "/checkout/:bookingId",
  verifyToken,
  async (req: AuthRequest, res) => {
    const bookingId = req.params.bookingId as string;
    const booking = await prisma.booking.findUnique({
      where: { id: bookingId },
      include: { turf: true },
    });

    if (!booking) {
      res.status(404).json({ success: false, message: "Booking not found" });
      return;
    }

    if (booking.playerId !== req.user!.id) {
      res.status(403).json({ success: false, message: "Not your booking" });
      return;
    }

    if (booking.status !== "PENDING") {
      res.status(400).json({
        success: false,
        message: "Booking is not pending payment",
      });
      return;
    }

    // Stripe test mode charge in USD; totalPrice 1200 BDT becomes a $12.00 test charge.
    let session;
    try {
      session = await stripe.checkout.sessions.create({
        mode: "payment",
        allowed_payment_method_types: ["card"],
        line_items: [
          {
            price_data: {
              currency: "usd",
              unit_amount: booking.totalPrice,
              product_data: {
                name: `Turf booking: ${booking.turf.name}`,
              },
            },
            quantity: 1,
          },
        ],
        success_url: `${process.env.CLIENT_URL}/payment/success?session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${process.env.CLIENT_URL}/payment/cancel`,
        metadata: { bookingId: booking.id },
      });

      await prisma.payment.upsert({
        where: { bookingId: booking.id },
        create: {
          bookingId: booking.id,
          stripeSessionId: session.id,
          amount: booking.totalPrice,
          status: "PENDING",
        },
        update: {
          stripeSessionId: session.id,
          status: "PENDING",
        },
      });
    } catch {
      res.status(500).json({ success: false, message: "Payment session failed" });
      return;
    }

    res.json({ success: true, url: session.url });
  }
);

// POST /verify — verify a Stripe payment session server-side
router.post(
  "/verify",
  verifyToken,
  async (req: AuthRequest, res) => {
    const verifySchema = z.object({
      sessionId: z.string().min(1),
    });

    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid input" });
      return;
    }

    // Never trust the frontend success page; always verify payment on the server with Stripe directly.
    let session;
    try {
      session = await stripe.checkout.sessions.retrieve(parsed.data.sessionId);
    } catch {
      res.status(400).json({ success: false, message: "Invalid session" });
      return;
    }

    const payment = await prisma.payment.findUnique({
      where: { stripeSessionId: session.id },
      include: { booking: true },
    });

    if (!payment) {
      res.status(404).json({ success: false, message: "Payment not found" });
      return;
    }

    if (session.payment_status === "paid" && payment.status !== "PAID") {
      await prisma.payment.update({
        where: { id: payment.id },
        data: { status: "PAID" },
      });
      await prisma.booking.update({
        where: { id: payment.bookingId },
        data: { status: "PAID" },
      });
    }

    res.json({
      success: true,
      paymentStatus: session.payment_status,
      bookingId: payment.bookingId,
    });
  }
);

// GET /admin — list all payments (admin only)
router.get(
  "/admin",
  verifyToken,
  requireRole("ADMIN"),
  async (_req: AuthRequest, res) => {
    const payments = await prisma.payment.findMany({
      include: {
        booking: {
          include: {
            turf: { select: { id: true, name: true, area: true } },
            player: { select: { id: true, name: true, email: true } },
          },
        },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, payments });
  }
);

export default router;
