/**
 * Why a message could not be sent. `outcome` decides what happens next:
 *   RETRY    definitely not sent, trying again can help (busy server, no connection)
 *   FAILED   definitely not sent, trying again does not help (wrong number, wrong password)
 *   UNKNOWN  the connection broke while sending, so it may have arrived. Never repeated automatically.
 *   SKIPPED  nothing to do (not set up, or the customer has no email / phone)
 */
export class SendError extends Error {
  constructor(outcome, message) {
    super(message);
    this.outcome = outcome;
  }
}
