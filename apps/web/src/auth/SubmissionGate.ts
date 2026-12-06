export class SubmissionGate {
  private isRunning = false

  async run<T>(
    action: () => Promise<T>,
    onPendingChange: (pending: boolean) => void,
  ): Promise<boolean> {
    if (this.isRunning) return false

    this.isRunning = true
    onPendingChange(true)
    try {
      await action()
      return true
    } finally {
      this.isRunning = false
      onPendingChange(false)
    }
  }
}
