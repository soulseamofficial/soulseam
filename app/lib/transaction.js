import mongoose from "mongoose";

/**
 * Run work(session) in a transaction and return its result.
 * Tries again when another request is changing the same data. Set `error.expected = true`
 * on an error that trying again can not fix.
 */
export async function inTransaction(work) {
  for (let attempt = 1; ; attempt++) {
    try {
      let result;
      await mongoose.connection.transaction(async (session) => {
        result = await work(session);
      });
      return result;
    } catch (error) {
      if (error.expected || attempt >= 6) throw error;
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 100 * attempt));
    }
  }
}
