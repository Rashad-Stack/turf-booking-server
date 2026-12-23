import { Router } from "express";
import z from "zod";
import prisma from "../lib/prisma";
import { AuthRequest, requireRole, verifyToken } from "../middleware/auth";

const router = Router();

// Every admin route passes both guards: logged in AND role is ADMIN.
router.use(verifyToken, requireRole("ADMIN"));

// GET /users — list all users
router.get("/users", async (_req, res) => {
  const users = await prisma.user.findMany({
    select: { id: true, name: true, email: true, role: true, isBlocked: true, createdAt: true },
    orderBy: { createdAt: "desc" },
  });

  res.json({ success: true, users });
});

// PATCH /users/:id/role — change a user's role
const roleSchema = z.object({
  role: z.enum(["PLAYER", "OWNER", "ADMIN"]),
});

router.patch("/users/:id/role", async (req: AuthRequest, res) => {
  const parsed = roleSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid role" });
    return;
  }

  if (req.params.id === req.user!.id) {
    res.status(400).json({ success: false, message: "You cannot change your own role" });
    return;
  }

  const user = await prisma.user.update({
    where: { id: req.params.id as string },
    data: { role: parsed.data.role },
    select: { id: true, name: true, email: true, role: true, isBlocked: true },
  });

  res.json({ success: true, user });
});

// PATCH /users/:id/block — block or unblock a user
const blockSchema = z.object({
  isBlocked: z.boolean(),
});

router.patch("/users/:id/block", async (req: AuthRequest, res) => {
  const parsed = blockSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid input" });
    return;
  }

  if (req.params.id === req.user!.id) {
    res.status(400).json({ success: false, message: "You cannot block yourself" });
    return;
  }

  const user = await prisma.user.update({
    where: { id: req.params.id as string },
    data: { isBlocked: parsed.data.isBlocked },
    select: { id: true, name: true, email: true, role: true, isBlocked: true },
  });

  res.json({ success: true, user });
});

// GET /stats — real DB stats for the admin dashboard, never hardcode these numbers.
router.get("/stats", async (_req, res) => {
  const [totalUsers, totalTurfs, totalBookings, paymentAgg] = await Promise.all([
    prisma.user.count(),
    prisma.turf.count(),
    prisma.booking.count(),
    prisma.payment.aggregate({
      where: { status: "PAID" },
      _sum: { amount: true },
      _count: true,
    }),
  ]);

  const totalRevenue = paymentAgg._sum.amount ?? 0;
  const paidPayments = paymentAgg._count;

  res.json({
    success: true,
    stats: {
      totalUsers,
      totalTurfs,
      totalBookings,
      totalRevenue,
      paidPayments,
    },
  });
});

export default router;
