import { after } from "next/server";

/** Do slow work after the customer already has the answer. */
export async function runAfterResponse(work) {
  try {
    after(work);
  } catch {
    await work(); // not inside a request, e.g. a script
  }
}
