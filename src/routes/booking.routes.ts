import { Router } from "express";
import z from "zod";
import prisma from "../lib/prisma";
import { AuthRequest, requireRole, verifyToken } from "../middleware/auth";

const router = Router();

const bookingSchema = z.object({
  turfId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
});

// POST / — create a booking (player or admin)
router.post(
  "/",
  verifyToken,
  requireRole("PLAYER", "ADMIN"),
  async (req: AuthRequest, res) => {
    const parsed = bookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid input" });
      return;
    }

    const { turfId, date, startTime, endTime } = parsed.data;

    const turf = await prisma.turf.findUnique({ where: { id: turfId } });
    if (!turf || !turf.isActive) {
      res.status(404).json({ success: false, message: "Turf not found" });
      return;
    }

    const existing = await prisma.booking.findFirst({
      where: { turfId, date, startTime },
    });

    if (existing) {
      if (existing.status !== "CANCELLED") {
        res.status(409).json({
          success: false,
          message: "This slot is already booked",
        });
        return;
      }
      // A cancelled booking would otherwise hold the slot forever because of
      // the unique constraint on [turfId, date, startTime]. Free it up.
      await prisma.payment.deleteMany({ where: { bookingId: existing.id } });
      await prisma.booking.delete({ where: { id: existing.id } });
    }

    const startHour = parseInt(startTime.split(":")[0], 10);
    const endHour = parseInt(endTime.split(":")[0], 10);
    const hours = endHour - startHour;
    if (hours <= 0) {
      res.status(400).json({ success: false, message: "Invalid time range" });
      return;
    }

    const totalPrice = turf.pricePerHour * hours;

    let booking;
    try {
      booking = await prisma.booking.create({
        data: {
          playerId: req.user!.id,
          turfId,
          date,
          startTime,
          endTime,
          totalPrice,
          status: "PENDING",
        },
      });
    } catch (error: any) {
      // Race-condition guard: two players clicking the same slot at the same
      // second cannot both win — the unique constraint ensures only one wins.
      if (error.code === "P2002") {
        res.status(409).json({
          success: false,
          message: "This slot is already booked",
        });
        return;
      }
      throw error;
    }

    res.status(201).json({ success: true, booking });
  }
);

// GET /mine — my bookings (player)
router.get("/mine", verifyToken, async (req: AuthRequest, res) => {
  const bookings = await prisma.booking.findMany({
    where: { playerId: req.user!.id },
    include: {
      turf: { select: { id: true, name: true, area: true, imageUrl: true } },
      payment: { select: { id: true, amount: true, status: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  res.json({ success: true, bookings });
});

// GET /owner — bookings for turfs I own (owner or admin)
router.get(
  "/owner",
  verifyToken,
  requireRole("OWNER", "ADMIN"),
  async (req: AuthRequest, res) => {
    const where: Record<string, unknown> =
      req.user!.role === "ADMIN" ? {} : { turf: { ownerId: req.user!.id } };

    const bookings = await prisma.booking.findMany({
      where,
      include: {
        turf: { select: { id: true, name: true, area: true } },
        player: { select: { id: true, name: true, email: true } },
        payment: { select: { id: true, amount: true, status: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, bookings });
  }
);

// PATCH /:id/status — approve/complete/cancel a booking (owner or admin)
router.patch(
  "/:id/status",
  verifyToken,
  requireRole("OWNER", "ADMIN"),
  async (req: AuthRequest, res) => {
    const statusSchema = z.object({
      status: z.enum(["APPROVED", "COMPLETED", "CANCELLED"]),
    });

    const parsed = statusSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid input" });
      return;
    }

    const booking = await prisma.booking.findUnique({
      where: { id: req.params.id as string },
      include: { turf: true },
    });

    if (!booking) {
      res.status(404).json({ success: false, message: "Booking not found" });
      return;
    }

    if (req.user!.role !== "ADMIN" && booking.turf.ownerId !== req.user!.id) {
      res.status(403).json({
        success: false,
        message: "Not your turf booking",
      });
      return;
    }

    const updated = await prisma.booking.update({
      where: { id: req.params.id as string },
      data: { status: parsed.data.status },
    });

    res.json({ success: true, booking: updated });
  }
);

// PATCH /:id/cancel — cancel my own booking (player or admin)
router.patch(
  "/:id/cancel",
  verifyToken,
  async (req: AuthRequest, res) => {
    const booking = await prisma.booking.findUnique({
      where: { id: req.params.id as string },
    });

    if (!booking) {
      res.status(404).json({ success: false, message: "Booking not found" });
      return;
    }

    if (
      booking.playerId !== req.user!.id &&
      req.user!.role !== "ADMIN"
    ) {
      res.status(403).json({ success: false, message: "Not your booking" });
      return;
    }

    const updated = await prisma.booking.update({
      where: { id: req.params.id as string },
      data: { status: "CANCELLED" },
    });

    res.json({ success: true, booking: updated });
  }
);

export default router;
