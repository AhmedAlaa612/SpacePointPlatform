import type { ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GitBranch, GripVertical, Lock } from "lucide-react";
import { resolveText } from "../../engine/bilingual";
import { BLOCK_REGISTRY } from "../../schema/registry";
import type { FormBlock, FormLang } from "../../schema/types";

export interface SortableBlockOutlineProps {
  blocks: FormBlock[];
  selectedBlockId: string | null;
  previewLang: FormLang;
  onSelect: (id: string) => void;
  onMoveToPosition: (id: string, pos: number) => void;
  onReorder: (fromIndex: number, toIndex: number) => void;
  renderOrderInput: (idx: number, block: FormBlock) => ReactNode;
}

interface SortableOutlineRowProps {
  block: FormBlock;
  idx: number;
  active: boolean;
  previewLang: FormLang;
  onSelect: (id: string) => void;
  renderOrderInput: (idx: number, block: FormBlock) => ReactNode;
}

function SortableOutlineRow({
  block,
  idx,
  active,
  previewLang,
  onSelect,
  renderOrderInput,
}: SortableOutlineRowProps) {
  const isPayment = block.type === "payment";
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: block.id,
    disabled: isPayment,
  });

  const label =
    resolveText(block.label, previewLang, "en") ||
    BLOCK_REGISTRY[block.type]?.label ||
    block.type;
  const hasLogic = Boolean(block.show_if?.rules?.length || block.require_if?.rules?.length);

  return (
    <div
      ref={setNodeRef}
      role="button"
      tabIndex={0}
      onClick={() => onSelect(block.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onSelect(block.id);
        }
      }}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        borderWidth: "1px",
        borderStyle: "solid",
        borderColor: active ? "hsl(var(--primary))" : "hsl(var(--border))",
        opacity: isDragging ? 0.65 : 1,
        zIndex: isDragging ? 10 : undefined,
      }}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-[10px] px-2 py-2 text-start transition-colors ${
        active ? "bg-primary/10 text-foreground" : "bg-transparent text-foreground"
      }`}
    >
      {isPayment ? (
        <span
          aria-label="Pinned to end"
          title="Always last step"
          className="flex h-6 w-5 shrink-0 items-center justify-center rounded-[10px] text-muted-foreground"
        >
          <Lock className="h-3 w-3" />
        </span>
      ) : (
        <button
          type="button"
          {...attributes}
          {...listeners}
          onClick={(e) => e.stopPropagation()}
          aria-label="Drag to reorder"
          className="flex h-6 w-5 shrink-0 cursor-grab items-center justify-center rounded-[10px] text-muted-foreground transition-colors hover:text-foreground active:cursor-grabbing"
        >
          <GripVertical className="h-3.5 w-3.5" />
        </button>
      )}

      <div onClick={(e) => e.stopPropagation()} className="shrink-0">
        {renderOrderInput(idx, block)}
      </div>

      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex items-center justify-between gap-1.5">
          <span className="break-words text-xs font-semibold">{label}</span>
          {hasLogic && (
            <GitBranch
              className="h-3 w-3 shrink-0 text-primary"
              aria-label="Has conditional logic"
            />
          )}
        </div>
        <div className="text-[11px] text-muted-foreground">
          {BLOCK_REGISTRY[block.type]?.label ?? block.type}
          {block.required ? <span className="ms-1 text-rose-500">*</span> : null}
        </div>
      </div>
    </div>
  );
}

export function SortableBlockOutline({
  blocks,
  selectedBlockId,
  previewLang,
  onSelect,
  onReorder,
  renderOrderInput,
}: SortableBlockOutlineProps) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates })
  );

  if (blocks.length === 0) {
    return (
      <p className="rounded-[10px] border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
        Add your first block above
      </p>
    );
  }

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const fromIndex = blocks.findIndex((b) => b.id === active.id);
    const toIndex = blocks.findIndex((b) => b.id === over.id);
    if (fromIndex >= 0 && toIndex >= 0 && fromIndex !== toIndex) {
      onReorder(fromIndex, toIndex);
    }
  };

  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={blocks.map((b) => b.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-1.5">
          {blocks.map((block, idx) => (
            <SortableOutlineRow
              key={block.id}
              block={block}
              idx={idx}
              active={block.id === selectedBlockId}
              previewLang={previewLang}
              onSelect={onSelect}
              renderOrderInput={renderOrderInput}
            />
          ))}
        </div>
      </SortableContext>
    </DndContext>
  );
}
