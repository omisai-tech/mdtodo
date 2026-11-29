export interface Section {
  id: string;
  title: string;
  level: number;
  start: number;
  contentStart: number;
  end: number;
}

export interface Task {
  id: string;
  title: string;
  completed: boolean;
  sectionId: string;
  parentId: string | null;
  depth: number;
  children: string[];
  start: number;
  end: number;
  checkbox: number;
  titleStart: number;
  titleEnd: number;
  indent: string;
  marker: string;
  contentIndent: number;
  structural: boolean;
  hasContent: boolean;
}

export interface Document {
  id: string;
  path: string;
  revision: string;
  raw: string;
  tasks: Task[];
  sections: Section[];
  warnings: string[];
}
export interface FileSummary {
  id: string;
  path: string;
  revision: string;
  total: number;
  completed: number;
  error?: string;
}
export interface WorkspaceState {
  name: string;
  mode: "file" | "directory";
  readonly: boolean;
  files: FileSummary[];
  csrfToken: string;
  warnings: string[];
}
export interface MutationResult {
  document: Document;
  undoToken?: string;
}
export interface ErrorBody {
  error: { code: string; message: string; currentRevision?: string };
}
