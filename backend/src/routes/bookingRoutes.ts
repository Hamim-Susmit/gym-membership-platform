import { Router } from "express";
import { prisma } from "../utils/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { authenticate } from "../middleware/auth.js";

export const bookingRoutes = Router();

bookingRoutes.get(
  "/",
  authenticate,
  asyncHandler(async (req, res) => {
    const userId = req.user?.userId;
    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    const bookings = await prisma.classBooking.findMany({
      where: { userId },
      select: {
        id: true,
        classId: true,
        status: true,
        class: {
          select: {
            id: true,
            name: true,
            startTime: true,
            endTime: true,
            trainerId: true,
            room: true
          }
        }
      },
      orderBy: { createdAt: "desc" }
    });

    res.status(200).json({ bookings });
  })
);

bookingRoutes.post(
  "/",
  authenticate,
  asyncHandler(async (req, res) => {
    const userId = req.user?.userId;
    const { classId } = req.body as { classId?: string };

    if (!userId) {
      return res.status(401).json({ message: "Unauthorized" });
    }

    if (!classId) {
      return res.status(400).json({ message: "classId is required" });
    }

    if (typeof classId !== "string") return res.status(400).json({message:"Invalid class"});
    const result = await prisma.$transaction(async tx => {
      // Serialize competitors for this class before counting available seats.
      await tx.$queryRaw`SELECT id FROM "Class" WHERE id = ${classId} FOR UPDATE`;
      const session = await tx.class.findUnique({where:{id:classId}});
      if (!session) return { status:404, body:{message:"Class not found"} };
      if (session.isCancelled || session.startTime <= new Date()) {
        return { status:409, body:{message:"Class unavailable"} };
      }
      const where = {classId_userId:{classId,userId}};
      const previous = await tx.classBooking.findUnique({where});
      if (previous && previous.status !== "CANCELLED") {
        return {status:409,body:{message:"Booking already exists"}};
      }
      const count = await tx.classBooking.count({where:{classId,status:"BOOKED"}});
      if (count >= session.capacity) return {status:409,body:{message:"Class is full"}};
      const booking = await tx.classBooking.upsert({where, create:{classId,userId}, update:{status:"BOOKED"}});
      await tx.auditLog.create({data:{actorUserId:userId,action:"BOOKING_CREATED",targetType:"BOOKING",targetId:booking.id,metadata:{classId}}});
      return {status:201,body:{booking}};
    });
    res.status(result.status).json(result.body);
  })
);

bookingRoutes.patch("/:bookingId", authenticate, asyncHandler(async (req, res) => {
  const userId = req.user?.userId;
  if (!userId) return res.status(401).json({message:"Unauthorized"});
  if (req.body?.status !== "CANCELLED") return res.status(400).json({message:"Members may only cancel reservations"});
  const id = req.params.bookingId;
  const booking = await prisma.$transaction(async tx => {
    const changed = await tx.classBooking.updateMany({
      where:{id,userId,status:"BOOKED",class:{startTime:{gt:new Date()}}},
      data:{status:"CANCELLED"}
    });
    if (!changed.count) return null;
    await tx.auditLog.create({data:{actorUserId:userId,action:"BOOKING_UPDATED",targetType:"BOOKING",targetId:id,metadata:{status:"CANCELLED"}}});
    return tx.classBooking.findUnique({where:{id}});
  });
  if (!booking) return res.status(404).json({message:"No cancellable reservation found"});
  res.json({booking});
}));
