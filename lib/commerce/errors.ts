export class CommerceError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "CommerceError";
  }
}
