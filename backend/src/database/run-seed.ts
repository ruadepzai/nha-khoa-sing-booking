import { DatabaseService } from './database.service';
import { seedDatabase } from './seed';

async function main() {
  const db = new DatabaseService();
  await db.init();
  const seeded = await seedDatabase(db, false);
  console.log(seeded ? 'Seeded Nha khoa Sing database successfully!' : 'Database already seeded.');
  await db.onModuleDestroy();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
