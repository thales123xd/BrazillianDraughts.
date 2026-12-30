import { index, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

export const accounts = pgTable("accounts", {
  // apelido em minúsculas: garante unicidade sem diferenciar maiúsculas
  nickKey: text("nick_key").primaryKey(),
  nickname: text("nickname").notNull(),
  salt: text("salt").notNull(),
  hash: text("hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    // SHA-256 do token; o token em si só existe no navegador do jogador
    tokenHash: text("token_hash").primaryKey(),
    nickKey: text("nick_key")
      .notNull()
      .references(() => accounts.nickKey, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("sessions_nick_key_idx").on(t.nickKey)],
);

// Salas guardadas quando uma instância do servidor é trocada (deploy, manutenção),
// para que os jogadores reconectem e continuem a partida na instância nova.
export const savedRooms = pgTable("saved_rooms", {
  code: text("code").primaryKey(),
  data: jsonb("data").notNull(),
  savedAt: timestamp("saved_at", { withTimezone: true }).notNull().defaultNow(),
});
