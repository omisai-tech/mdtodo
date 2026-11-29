export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public currentRevision?: string,
  ) {
    super(message);
  }
}
export function conflict(revision?: string): never {
  throw new AppError(
    409,
    "CONFLICT",
    "The Markdown file changed. Reload the latest version and reapply your edit.",
    revision,
  );
}
export function unsafe(message: string): never {
  throw new AppError(422, "AMBIGUOUS_EDIT", message);
}
