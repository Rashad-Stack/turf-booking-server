import { Router, Response, CookieOptions } from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import z from "zod";
import { Role } from "@prisma/client";
import prisma from "../lib/prisma";
import { AuthRequest, verifyToken } from "../middleware/auth";

const router = Router();

const COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: (process.env.NODE_ENV === "production"
    ? "none"
    : "lax") as "lax" | "none" | "strict",
  path: "/",
  maxAge: COOKIE_MAX_AGE,
};

const sendToken = (
  res: Response,
  user: { id: string; name: string; email: string; role: string }
) => {
  const token = jwt.sign(
    { id: user.id, role: user.role },
    process.env.JWT_SECRET as string,
    { expiresIn: "7d" }
  );
  res.cookie("token", token, cookieOptions);
  res.json({ success: true, user, token });
};

const registerSchema = z.object({
  name: z.string().min(2),
  email: z.string().email(),
  password: z.string().min(6),
  role: z.enum(["PLAYER", "OWNER"]).default("PLAYER"),
});

router.post("/register", async (req: AuthRequest, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid input" });
    return;
  }

  const { name, email, password, role } = parsed.data;

  const existing = await prisma.user.findUnique({ where: { email } });
  if (existing) {
    res.status(409).json({ success: false, message: "Email already registered" });
    return;
  }

  const hashedPassword = await bcrypt.hash(password, 10);
  const user = await prisma.user.create({
    data: { name, email, password: hashedPassword, role },
    select: { id: true, name: true, email: true, role: true },
  });

  sendToken(res, {
    id: user.id,
    name: user.name,
    email: user.email,
    role: String(user.role),
  });
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post("/login", async (req: AuthRequest, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ success: false, message: "Invalid input" });
    return;
  }

  const { email, password } = parsed.data;

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !user.password) {
    res.status(401).json({ success: false, message: "Invalid email or password" });
    return;
  }

  if (user.isBlocked) {
    res.status(403).json({ success: false, message: "Your account is blocked" });
    return;
  }

  const isMatch = await bcrypt.compare(password, user.password);
  if (!isMatch) {
    res.status(401).json({ success: false, message: "Invalid email or password" });
    return;
  }

  sendToken(res, {
    id: user.id,
    name: user.name,
    email: user.email,
    role: String(user.role),
  });
});

router.post("/google", async (req: AuthRequest, res: Response) => {
  const { credential } = req.body;
  if (!credential) {
    res.status(400).json({ success: false, message: "Missing Google credential" });
    return;
  }

  const tokenInfoRes = await fetch(
    `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`
  );
  if (!tokenInfoRes.ok) {
    console.error(
      "Google tokeninfo failed:",
      tokenInfoRes.status,
      await tokenInfoRes.text().catch(() => "")
    );
    res.status(401).json({ success: false, message: "Invalid Google token" });
    return;
  }

  const payload = (await tokenInfoRes.json()) as {
    aud: string;
    email: string;
    email_verified: string | boolean;
    name?: string;
    picture?: string;
    sub: string;
  };

  const expectedAud = process.env.GOOGLE_CLIENT_ID;
  const receivedAud = payload.aud.trim();
  const emailVerified =
    payload.email_verified === true || payload.email_verified === "true";

  if (receivedAud !== expectedAud || !emailVerified) {
    console.error("Google token validation failed:", {
      expectedAud,
      receivedAud,
      audMatch: receivedAud === expectedAud,
      emailVerified,
      emailVerifiedRaw: payload.email_verified,
    });
    res.status(401).json({ success: false, message: "Invalid Google token" });
    return;
  }

  const email = payload.email;
  let user: {
    id: string;
    name: string;
    email: string;
    role: Role;
    isBlocked: boolean;
  } | null = await prisma.user.findUnique({ where: { email } });

  if (user) {
    if (user.isBlocked) {
      res.status(403).json({ success: false, message: "Your account is blocked" });
      return;
    }
  } else {
    const created = await prisma.user.create({
      data: {
        name: payload.name || email.split("@")[0],
        email,
        googleId: payload.sub,
        avatar: payload.picture ?? null,
        role: "PLAYER" as Role,
      },
      select: { id: true, name: true, email: true, role: true, isBlocked: true },
    });
    user = created;
  }

  if (!user) {
    res.status(500).json({ success: false, message: "Something went wrong" });
    return;
  }

  sendToken(res, {
    id: user.id,
    name: user.name,
    email: user.email,
    role: String(user.role),
  });
});

router.get("/me", verifyToken, async (req: AuthRequest, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.user!.id },
    select: { id: true, name: true, email: true, role: true, avatar: true },
  });

  if (!user) {
    res.status(404).json({ success: false, message: "User not found" });
    return;
  }

  res.json({ success: true, user });
});

router.post("/logout", (_req: AuthRequest, res: Response) => {
  res.clearCookie("token", cookieOptions);
  res.json({ success: true, message: "Logged out" });
});

export default router;
