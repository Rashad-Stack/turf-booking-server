import { Router } from "express";
import z from "zod";
import prisma from "../lib/prisma";
import { AuthRequest, requireRole, verifyToken } from "../middleware/auth";

const router = Router();

const turfSchema = z.object({
  name: z.string().min(3),
  description: z.string().min(10),
  area: z.string().min(2),
  address: z.string().min(5),
  sport: z.string().default("Football"),
  pricePerHour: z.number().int().positive(),
  imageUrl: z.string().url(),
});

// GET / — public search, filter, sort, pagination
router.get("/", async (req, res) => {
  const search = (req.query.search as string) || "";
  const area = (req.query.area as string) || "";
  const sort = (req.query.sort as string) || "newest";
  const page = Math.max(1, Number(req.query.page as string) || 1);
  const limit = Math.min(20, Math.max(1, Number(req.query.limit as string) || 6));

  const where: Record<string, unknown> = { isActive: true };

  if (area) {
    where.area = area;
  }

  if (search) {
    where.OR = [
      { name: { contains: search, mode: "insensitive" } },
      { area: { contains: search, mode: "insensitive" } },
      { description: { contains: search, mode: "insensitive" } },
    ];
  }

  let orderBy: Record<string, string> = { createdAt: "desc" };
  if (sort === "priceAsc") {
    orderBy = { pricePerHour: "asc" };
  } else if (sort === "priceDesc") {
    orderBy = { pricePerHour: "desc" };
  }

  const [turfs, total] = await Promise.all([
    prisma.turf.findMany({
      where,
      orderBy,
      skip: (page - 1) * limit,
      take: limit,
      include: { owner: { select: { id: true, name: true } } },
    }),
    prisma.turf.count({ where }),
  ]);

  res.json({
    success: true,
    turfs,
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    },
  });
});

// GET /areas — public distinct areas (must be before GET /:id)
router.get("/areas", async (_req, res) => {
  const areas = await prisma.turf.findMany({
    where: { isActive: true },
    select: { area: true },
    distinct: ["area"],
    orderBy: { area: "asc" },
  });

  res.json({ success: true, areas: areas.map((a) => a.area) });
});

// GET /:id — public
router.get("/:id", async (req, res) => {
  const turfId = req.params.id as string;
  const turf = await prisma.turf.findUnique({
    where: { id: turfId },
    include: { owner: { select: { id: true, name: true, email: true } } },
  });

  if (!turf) {
    res.status(404).json({ success: false, message: "Turf not found" });
    return;
  }

  res.json({ success: true, turf });
});

// GET /mine/list — protected, owner or admin
router.get(
  "/mine/list",
  verifyToken,
  requireRole("OWNER", "ADMIN"),
  async (req: AuthRequest, res) => {
    const where: Record<string, unknown> =
      req.user!.role === "ADMIN" ? {} : { ownerId: req.user!.id };

    const turfs = await prisma.turf.findMany({
      where,
      orderBy: { createdAt: "desc" },
    });

    res.json({ success: true, turfs });
  }
);

// POST / — protected, create turf
router.post(
  "/",
  verifyToken,
  requireRole("OWNER", "ADMIN"),
  async (req: AuthRequest, res) => {
    const parsed = turfSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid input" });
      return;
    }

    const turf = await prisma.turf.create({
      data: { ...parsed.data, ownerId: req.user!.id },
    });

    res.status(201).json({ success: true, turf });
  }
);

// PATCH /:id — protected, update turf
router.patch(
  "/:id",
  verifyToken,
  requireRole("OWNER", "ADMIN"),
  async (req: AuthRequest, res) => {
    const turfId = req.params.id as string;
    const existing = await prisma.turf.findUnique({ where: { id: turfId } });
    if (!existing) {
      res.status(404).json({ success: false, message: "Turf not found" });
      return;
    }

    // Ownership check on the server; hiding the edit button is not security.
    if (req.user!.role !== "ADMIN" && existing.ownerId !== req.user!.id) {
      res.status(403).json({ success: false, message: "Not your turf" });
      return;
    }

    const updateSchema = turfSchema
      .partial()
      .extend({ isActive: z.boolean().optional() });
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ success: false, message: "Invalid input" });
      return;
    }

    const turf = await prisma.turf.update({
      where: { id: turfId },
      data: parsed.data,
    });

    res.json({ success: true, turf });
  }
);

// DELETE /:id — protected, delete or deactivate turf
router.delete(
  "/:id",
  verifyToken,
  requireRole("OWNER", "ADMIN"),
  async (req: AuthRequest, res) => {
    const turfId = req.params.id as string;
    const existing = await prisma.turf.findUnique({ where: { id: turfId } });
    if (!existing) {
      res.status(404).json({ success: false, message: "Turf not found" });
      return;
    }

    // Ownership check on the server; hiding the delete button is not security.
    if (req.user!.role !== "ADMIN" && existing.ownerId !== req.user!.id) {
      res.status(403).json({ success: false, message: "Not your turf" });
      return;
    }

    const bookingCount = await prisma.booking.count({
      where: { turfId },
    });

    if (bookingCount > 0) {
      await prisma.turf.update({
        where: { id: turfId },
        data: { isActive: false },
      });
      res.json({ success: true, message: "Turf deactivated (has bookings)" });
      return;
    }

    await prisma.turf.delete({ where: { id: turfId } });
    res.json({ success: true, message: "Turf deleted" });
  }
);

export default router;
