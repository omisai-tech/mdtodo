export type Filter = "all" | "pending" | "completed";
export interface EditDraft {
  fileId: string;
  taskId: string;
  revision: string;
  value: string;
}
export interface CreateDraft {
  fileId: string;
  sectionId: string;
  parentId?: string;
  revision: string;
  value: string;
}
export interface CreateSectionDraft {
  fileId: string;
  revision: string;
  value: string;
}
