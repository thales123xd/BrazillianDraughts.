// Armazenamento usado na Netlify: mesma interface de lib/file-store.js, sobre o
// Netlify Database.
import { createHash } from "node:crypto";
import { and, desc, eq, gt, inArray, lt, sql } from "drizzle-orm";
import { db } from "../db/index.mjs";
import { accounts, savedRooms, sessions } from "../db/schema.mjs";

const MAX_SESSIONS_PER_USER = 20;
const roomCutoff = sql`now() - interval '10 minutes'`;

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

export const dbStore = {
  async getUser(key) {
    const [user] = await db.select().from(accounts).where(eq(accounts.nickKey, key));
    return user ?? null;
  },

  // Devolve false se o apelido já existir.
  async createUser(key, user) {
    const created = await db
      .insert(accounts)
      .values({ nickKey: key, nickname: user.nickname, salt: user.salt, hash: user.hash })
      .onConflictDoNothing()
      .returning({ nickKey: accounts.nickKey });
    return created.length > 0;
  },

  async addSession(token, key) {
    await db.insert(sessions).values({ tokenHash: hashToken(token), nickKey: key });
    const excess = db
      .select({ tokenHash: sessions.tokenHash })
      .from(sessions)
      .where(eq(sessions.nickKey, key))
      .orderBy(desc(sessions.createdAt))
      .offset(MAX_SESSIONS_PER_USER);
    await db.delete(sessions).where(inArray(sessions.tokenHash, excess));
  },

  // Apelido dono da sessão, ou null.
  async getSessionNickname(token) {
    const [row] = await db
      .select({ nickname: accounts.nickname })
      .from(sessions)
      .innerJoin(accounts, eq(sessions.nickKey, accounts.nickKey))
      .where(eq(sessions.tokenHash, hashToken(token)));
    return row ? row.nickname : null;
  },

  async deleteSession(token) {
    await db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
  },

  async saveRooms(rooms) {
    await db.delete(savedRooms).where(lt(savedRooms.savedAt, roomCutoff));
    if (!rooms.length) return;
    await db
      .insert(savedRooms)
      .values(rooms.map((room) => ({ code: room.code, data: room })))
      .onConflictDoUpdate({
        target: savedRooms.code,
        set: { data: sql`excluded.data`, savedAt: sql`now()` },
      });
  },

  // Retira a sala do banco: a partir daí ela vive na memória desta instância.
  async takeRoom(code) {
    const [row] = await db
      .delete(savedRooms)
      .where(and(eq(savedRooms.code, code), gt(savedRooms.savedAt, roomCutoff)))
      .returning({ data: savedRooms.data });
    return row ? row.data : null;
  },
};
