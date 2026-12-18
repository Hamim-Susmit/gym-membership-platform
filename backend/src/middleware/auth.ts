import { prisma } from "../utils/prisma.js";
import type { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export type AuthRole = {
  name: string;
  locationId?: string | null;
};

export type AuthPayload = {
  userId: string;
  roles: AuthRole[];
};

export const authenticate = async (req: Request, res: Response, next: NextFunction) => {
  const header = req.headers.authorization;
  if (!header) {
    return res.status(401).json({ message: "Missing Authorization header" });
  }

  const [scheme, token] = header.split(" ");
  if (scheme !== "Bearer" || !token) {
    return res.status(401).json({ message: "Invalid Authorization header" });
  }

  let payload: AuthPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as AuthPayload;
    if (typeof payload.userId !== "string") return res.sendStatus(401);
  } catch {
    return res.status(401).json({ message: "Invalid or expired token" });
  }
  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { isActive: true, roles: { select: { locationId: true, role: { select: { name: true } } } } }
    });
    if (!user) return res.sendStatus(401);
    if (!user.isActive) return res.sendStatus(403);
    req.user = { userId: payload.userId, roles: user.roles.map(r => ({ name: r.role.name, locationId: r.locationId })) };
    return next();
  } catch (error) {
    return next(error);
  }
};
