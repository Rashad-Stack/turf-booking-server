import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";

const prisma = new PrismaClient();

async function main() {
  const hashed = await bcrypt.hash("Test@1234", 10);

  await prisma.user.upsert({
    where: { email: "admin@turfbook.test" },
    update: {},
    create: {
      name: "Admin",
      email: "admin@turfbook.test",
      password: hashed,
      role: "ADMIN",
    },
  });

  await prisma.user.upsert({
    where: { email: "owner@turfbook.test" },
    update: {},
    create: {
      name: "Turf Owner",
      email: "owner@turfbook.test",
      password: hashed,
      role: "OWNER",
    },
  });

  await prisma.user.upsert({
    where: { email: "player@turfbook.test" },
    update: {},
    create: {
      name: "Player",
      email: "player@turfbook.test",
      password: hashed,
      role: "PLAYER",
    },
  });

  const owner = await prisma.user.findUnique({
    where: { email: "owner@turfbook.test" },
  });

  if (!owner) {
    throw new Error("Owner user not found");
  }

  const turfs = [
    {
      name: "Mirpur Strikers Turf",
      area: "Mirpur",
      pricePerHour: 1200,
    },
    {
      name: "Uttara Night Arena",
      area: "Uttara",
      pricePerHour: 1500,
    },
    {
      name: "Dhanmondi Lake Court",
      area: "Dhanmondi",
      pricePerHour: 1800,
    },
    {
      name: "Badda Green Field",
      area: "Badda",
      pricePerHour: 1000,
    },
    {
      name: "Banani Kickoff Arena",
      area: "Banani",
      pricePerHour: 1600,
      imageUrl: "https://images.unsplash.com/photo-1529900748604-07564a03e7a6",
    },
    {
      name: "Mohammadpur Sports Hub",
      area: "Mohammadpur",
      pricePerHour: 1100,
      imageUrl: "https://images.unsplash.com/photo-1574629810360-7efbbe195018",
    },
    {
      name: "Bashundhara Play Zone",
      area: "Bashundhara",
      pricePerHour: 2000,
      imageUrl: "https://images.unsplash.com/photo-1522778119026-d647f0596c20?w=800&q=80",
    },
    {
      name: "Farmgate Futsal Court",
      area: "Farmgate",
      pricePerHour: 900,
      sport: "Futsal",
      imageUrl: "https://images.unsplash.com/photo-1518604666860-9ed391f76460",
    },
    {
      name: "Gulshan Elite Turf",
      area: "Gulshan",
      pricePerHour: 2500,
      imageUrl: "https://images.unsplash.com/photo-1489944440615-453fc2b6a9a9",
    },
    {
      name: "Jatrabari Goal Ground",
      area: "Jatrabari",
      pricePerHour: 800,
      imageUrl: "https://images.unsplash.com/photo-1526232761682-d26e03ac148e",
    },
  ];

  for (const t of turfs) {
  const existing = await prisma.turf.findFirst({
    where: { name: t.name },
  });
    if (existing) continue;

    await prisma.turf.create({
      data: {
        name: t.name,
        description: `${t.name} — floodlit artificial turf, changing room and parking.`,
        area: t.area,
        address: `${t.area}, Dhaka`,
        imageUrl: t.imageUrl ?? "https://images.unsplash.com/photo-1459865264687-595d652de67e",
        pricePerHour: t.pricePerHour,
        sport: t.sport ?? "Football",
        ownerId: owner.id,
      },
    });
  }

  console.log("Seed done. Admin: admin@turfbook.test");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => {
    prisma.$disconnect();
  });
