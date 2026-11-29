import {
  useDraggable,
  useDroppable,
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  type KeyboardCoordinateGetter,
} from "@dnd-kit/core";
import type { ReactNode } from "react";
import { GripVertical } from "lucide-react";
import type { Document, Task, Section } from "../../shared/models";
import { cn } from "../lib/utils";

export interface DragData {
  kind: "task" | "section";
  fileId: string;
  revision: string;
  sectionId: string;
  parentId: string | null;
  taskId?: string;
  title: string;
}
export function compatible(source: DragData, target: DragData): boolean {
  return (
    source.fileId === target.fileId &&
    (target.kind === "section"
      ? source.parentId === null
      : source.parentId === target.parentId)
  );
}
export const collisionDetection: CollisionDetection = (args) => {
  const source = args.active.data.current as DragData;
  const droppableContainers = args.droppableContainers.filter(
    (container) =>
      container.id !== args.active.id &&
      compatible(source, container.data.current as DragData),
  );
  const hits = pointerWithin({ ...args, droppableContainers });
  return hits.length
    ? hits.sort(
        (a, b) =>
          Number(String(a.id).startsWith("section:")) -
          Number(String(b.id).startsWith("section:")),
      )
    : closestCenter({ ...args, droppableContainers });
};
export const keyboardCoordinates: KeyboardCoordinateGetter = (
  event,
  { currentCoordinates, context },
) => {
  const { active, collisionRect, droppableContainers, droppableRects } =
    context;
  if (
    !active ||
    !collisionRect ||
    !["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.code)
  )
    return;
  event.preventDefault();
  const source = active.data.current as DragData;
  const horizontal = event.code === "ArrowLeft" || event.code === "ArrowRight";
  const forward = event.code === "ArrowRight" || event.code === "ArrowDown";
  const x = collisionRect.left + collisionRect.width / 2;
  const y = collisionRect.top + collisionRect.height / 2;
  const candidates = droppableContainers
    .getEnabled()
    .flatMap((container) => {
      const target = container.data.current as DragData;
      const rect = droppableRects.get(container.id);
      if (
        !rect ||
        container.id === active.id ||
        !compatible(source, target) ||
        (horizontal ? target.kind !== "section" : target.kind !== "task")
      )
        return [];
      const dx = rect.left + rect.width / 2 - x;
      const dy = rect.top + rect.height / 2 - y;
      const delta = horizontal ? dx : dy;
      if (forward ? delta <= 1 : delta >= -1) return [];
      return [
        {
          dx,
          dy,
          distance: Math.abs(delta) + 4 * Math.abs(horizontal ? dy : dx),
        },
      ];
    })
    .sort((a, b) => a.distance - b.distance);
  const next = candidates[0];
  return next
    ? { x: currentCoordinates.x + next.dx, y: currentCoordinates.y + next.dy }
    : undefined;
};

export function DraggableTask({
  doc,
  task,
  disabled,
  children,
  card = false,
}: {
  doc: Document;
  task: Task;
  disabled: boolean;
  children: (handle: ReactNode) => ReactNode;
  card?: boolean;
}) {
  const id = `task:${doc.id}:${task.id}`;
  const data: DragData = {
    kind: "task",
    fileId: doc.id,
    revision: doc.revision,
    sectionId: task.sectionId,
    parentId: task.parentId,
    taskId: task.id,
    title: task.title,
  };
  const drag = useDraggable({
    id,
    data,
    disabled: disabled || !task.structural,
  });
  const drop = useDroppable({
    id,
    data,
    disabled: disabled || !task.structural,
  });
  const handle = (
    <button
      ref={drag.setActivatorNodeRef}
      {...drag.listeners}
      {...drag.attributes}
      disabled={disabled || !task.structural}
      className="drag-handle"
      aria-label={`Drag ${task.title}`}
      title="Drag to move. Space to pick up, arrows to move, Space to drop."
    >
      <GripVertical />
    </button>
  );
  return (
    <li
      ref={(node) => {
        drag.setNodeRef(node);
        drop.setNodeRef(node);
      }}
      className={cn(
        "task-branch",
        card && "task-card",
        drop.isOver && "drop-target",
        drag.isDragging && "dragging",
      )}
      style={
        drag.transform
          ? {
              transform: `translate3d(${drag.transform.x}px, ${drag.transform.y}px, 0)`,
            }
          : undefined
      }
    >
      {children(handle)}
    </li>
  );
}
export function DroppableSection({
  doc,
  section,
  disabled,
  children,
  board,
}: {
  doc: Document;
  section: Section;
  disabled: boolean;
  children: ReactNode;
  board: boolean;
}) {
  const data: DragData = {
    kind: "section",
    fileId: doc.id,
    revision: doc.revision,
    sectionId: section.id,
    parentId: null,
    title: section.title,
  };
  const drop = useDroppable({
    id: `section:${doc.id}:${section.id}`,
    data,
    disabled,
  });
  return (
    <section
      id={`section:${doc.id}:${section.id}`}
      ref={drop.setNodeRef}
      className={cn(
        "task-section",
        board && "board-column",
        drop.isOver && "section-drop-target",
      )}
    >
      {children}
    </section>
  );
}
