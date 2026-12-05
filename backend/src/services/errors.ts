/**
 * An error written for the user (bad amount, protocol paused, low balance). The API returns its message as is.
 */
export class DepositError extends Error {
  constructor(message: string, public readonly status: number = 400) {
    super(message);
  }
}

/**
 * A transaction Hermes built failed its simulation. Shown like any DepositError, and counted per route in the admin.
 */
export class SimulationError extends DepositError {
  constructor(message: string, status: number = 422) {
    super(message, status);
  }
}
