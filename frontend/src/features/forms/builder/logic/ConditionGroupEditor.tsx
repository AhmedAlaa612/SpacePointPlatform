import { useEffect, useMemo, useState } from "react";
import { ChevronDown, Plus, Trash2 } from "lucide-react";
import {
  SearchableSelect,
  type SearchableSelectOption,
} from "@/components/ui/SearchableSelect";
import { resolveText } from "../../engine/bilingual";
import {
  BLOCK_REGISTRY,
  INPUT_BLOCK_TYPES,
  OPTION_BLOCK_TYPES,
} from "../../schema/registry";
import type {
  BlockType,
  ConditionGroup,
  ConditionOperator,
  ConditionRule,
  FormBlock,
  FormLang,
} from "../../schema/types";

export interface ConditionGroupEditorProps {
  title: string;
  value: ConditionGroup | null | undefined;
  blocks: FormBlock[];
  currentBlockId: string;
  previewLang: FormLang;
  onChange: (group: ConditionGroup | null) => void;
}

type FieldKind = "option" | "numeric" | "toggle" | "text";

const NUMERIC_BLOCK_TYPES = new Set<BlockType>(["number", "rating", "scale"]);

const OPERATORS_BY_KIND: Record<FieldKind, SearchableSelectOption[]> = {
  option: [
    { value: "eq", label: "Is" },
    { value: "neq", label: "Is not" },
    { value: "contains", label: "Includes" },
    { value: "is_empty", label: "Is empty" },
    { value: "is_not_empty", label: "Is answered" },
  ],
  numeric: [
    { value: "eq", label: "=" },
    { value: "neq", label: "!=" },
    { value: "gt", label: ">" },
    { value: "gte", label: ">=" },
    { value: "lt", label: "<" },
    { value: "lte", label: "<=" },
    { value: "is_empty", label: "Is empty" },
    { value: "is_not_empty", label: "Is answered" },
  ],
  toggle: [
    { value: "eq", label: "Is" },
    { value: "is_empty", label: "Is empty" },
    { value: "is_not_empty", label: "Is answered" },
  ],
  text: [
    { value: "eq", label: "Equals" },
    { value: "neq", label: "Not equals" },
    { value: "contains", label: "Contains" },
    { value: "not_contains", label: "Does not contain" },
    { value: "is_empty", label: "Is empty" },
    { value: "is_not_empty", label: "Is answered" },
  ],
};

function getFieldKind(type: BlockType | undefined): FieldKind {
  if (!type) return "text";
  if (OPTION_BLOCK_TYPES.has(type)) return "option";
  if (NUMERIC_BLOCK_TYPES.has(type)) return "numeric";
  if (type === "toggle") return "toggle";
  return "text";
}

function isValuelessOperator(operator: ConditionOperator): boolean {
  return operator === "is_empty" || operator === "is_not_empty";
}

function getDefaultValueForKind(kind: FieldKind): unknown {
  if (kind === "toggle") return true;
  return "";
}

export function ConditionGroupEditor({
  title,
  value,
  blocks,
  currentBlockId,
  previewLang,
  onChange,
}: ConditionGroupEditorProps) {
  const rules = value?.rules ?? [];
  const matchMode: "all" | "any" = value?.match === "any" ? "any" : "all";
  const [expanded, setExpanded] = useState<boolean>(() => rules.length > 0);
  const dir = previewLang === "ar" ? "rtl" : "ltr";

  useEffect(() => {
    setExpanded((value?.rules?.length ?? 0) > 0);
  }, [currentBlockId]);

  const candidates = useMemo(() => {
    const result: Array<{ block: FormBlock; number: number }> = [];
    let inputIndex = 0;
    for (const block of blocks) {
      if (!INPUT_BLOCK_TYPES.has(block.type)) continue;
      inputIndex += 1;
      if (block.id === currentBlockId) continue;
      result.push({ block, number: inputIndex });
    }
    return result;
  }, [blocks, currentBlockId]);

  const blockById = useMemo(() => {
    const map = new Map<string, FormBlock>();
    for (const block of blocks) {
      map.set(block.id, block);
    }
    return map;
  }, [blocks]);

  const fieldOptions: SearchableSelectOption[] = useMemo(
    () =>
      candidates.map(({ block, number }) => {
        const text =
          resolveText(block.label, previewLang) ||
          BLOCK_REGISTRY[block.type].label;
        return {
          value: block.id,
          label: `${number}. ${text}`,
          sublabel: BLOCK_REGISTRY[block.type].label,
          keywords: block.id,
        };
      }),
    [candidates, previewLang],
  );

  const commitRules = (nextRules: ConditionRule[], nextMatch = matchMode) => {
    if (nextRules.length === 0) {
      onChange(null);
      return;
    }
    onChange({
      match: nextMatch,
      rules: nextRules,
    });
  };

  const handleAddRule = () => {
    const first = candidates[0]?.block;
    if (!first) return;
    const kind = getFieldKind(first.type);
    const nextRule: ConditionRule = {
      field_id: first.id,
      operator: "eq",
      value: getDefaultValueForKind(kind),
    };
    setExpanded(true);
    commitRules([...rules, nextRule]);
  };

  const handleUpdateRule = (index: number, nextRule: ConditionRule) => {
    const nextRules = rules.map((r, i) => (i === index ? nextRule : r));
    commitRules(nextRules);
  };

  const handleRemoveRule = (index: number) => {
    const nextRules = rules.filter((_, i) => i !== index);
    commitRules(nextRules);
  };

  const handleFieldChange = (index: number, nextFieldId: string) => {
    const current = rules[index];
    const target = blockById.get(nextFieldId);
    const nextKind = getFieldKind(target?.type);
    const validOps = OPERATORS_BY_KIND[nextKind];
    const keepsOp = validOps.some((o) => o.value === current.operator);
    const nextOp: ConditionOperator = keepsOp ? current.operator : "eq";
    handleUpdateRule(index, {
      field_id: nextFieldId,
      operator: nextOp,
      value: isValuelessOperator(nextOp)
        ? undefined
        : getDefaultValueForKind(nextKind),
    });
  };

  const handleOperatorChange = (
    index: number,
    nextOp: ConditionOperator,
    kind: FieldKind,
  ) => {
    const current = rules[index];
    const valueless = isValuelessOperator(nextOp);
    const nextValue = valueless
      ? undefined
      : current.value === undefined
        ? getDefaultValueForKind(kind)
        : current.value;
    handleUpdateRule(index, {
      ...current,
      operator: nextOp,
      value: nextValue,
    });
  };

  return (
    <div className="border-t border-border pt-3">
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 text-start text-xs font-semibold text-foreground transition-colors hover:text-primary"
      >
        <span className="flex items-center gap-2">
          <span>{title}</span>
          {rules.length > 0 && (
            <span className="inline-flex h-5 min-w-5 items-center justify-center rounded-[10px] bg-primary/15 px-1.5 text-[11px] font-semibold tabular-nums text-primary">
              {rules.length}
            </span>
          )}
        </span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform ${
            expanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {expanded && (
        <div className="mt-3 space-y-2.5">
          {candidates.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Add another question first
            </p>
          ) : (
            <>
              {rules.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { value: "all", label: "Match ALL" },
                      { value: "any", label: "Match ANY" },
                    ] as const
                  ).map((opt) => {
                    const active = matchMode === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        aria-pressed={active}
                        onClick={() => commitRules(rules, opt.value)}
                        style={{
                          borderWidth: "1px",
                          borderStyle: "solid",
                          borderColor: active
                            ? "hsl(var(--primary))"
                            : "hsl(var(--border))",
                          backgroundColor: active
                            ? "hsl(var(--primary) / 0.12)"
                            : "transparent",
                        }}
                        className={`h-8 rounded-[10px] text-xs font-semibold transition-colors ${
                          active
                            ? "text-primary"
                            : "text-muted-foreground hover:text-foreground"
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              )}

              {rules.map((rule, index) => {
                const targetBlock = blockById.get(rule.field_id);
                const kind = getFieldKind(targetBlock?.type);
                const operatorOptions = OPERATORS_BY_KIND[kind];
                const hideValue = isValuelessOperator(rule.operator);
                const ruleFieldOptions =
                  targetBlock || !rule.field_id
                    ? fieldOptions
                    : [
                        ...fieldOptions,
                        {
                          value: rule.field_id,
                          label: rule.field_id,
                          sublabel: "Missing field",
                          disabled: true,
                        },
                      ];
                const optionChoices: SearchableSelectOption[] =
                  targetBlock && kind === "option"
                    ? targetBlock.options.map((opt) => ({
                        value: opt.id,
                        label: resolveText(opt.label, previewLang) || opt.id,
                        keywords: opt.id,
                      }))
                    : [];

                return (
                  <div
                    key={`${rule.field_id}-${index}`}
                    className="space-y-2 rounded-[10px] border border-border bg-transparent p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold tabular-nums text-muted-foreground">
                        Rule {index + 1}
                      </span>
                      <button
                        type="button"
                        aria-label={`Remove rule ${index + 1}`}
                        onClick={() => handleRemoveRule(index)}
                        className="inline-flex h-6 w-6 items-center justify-center rounded-[10px] text-rose-500 transition-colors hover:bg-rose-500/10"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-muted-foreground">
                        Field
                      </label>
                      <SearchableSelect
                        value={rule.field_id}
                        onChange={(nextFieldId) =>
                          handleFieldChange(index, nextFieldId)
                        }
                        options={ruleFieldOptions}
                        placeholder="Select question..."
                        size="sm"
                        className="w-full"
                      />
                    </div>

                    <div className="space-y-1">
                      <label className="block text-[11px] font-semibold text-muted-foreground">
                        Operator
                      </label>
                      <SearchableSelect
                        value={rule.operator}
                        onChange={(nextOp) =>
                          handleOperatorChange(
                            index,
                            nextOp as ConditionOperator,
                            kind,
                          )
                        }
                        options={operatorOptions}
                        placeholder="Select operator..."
                        size="sm"
                        className="w-full"
                      />
                    </div>

                    {!hideValue && (
                      <div className="space-y-1">
                        <label className="block text-[11px] font-semibold text-muted-foreground">
                          Value
                        </label>

                        {kind === "option" ? (
                          <SearchableSelect
                            value={
                              typeof rule.value === "string" ? rule.value : ""
                            }
                            onChange={(val) =>
                              handleUpdateRule(index, { ...rule, value: val })
                            }
                            options={optionChoices}
                            placeholder="Select option..."
                            emptyText="No options defined"
                            size="sm"
                            className="w-full"
                          />
                        ) : kind === "toggle" ? (
                          <div className="grid grid-cols-2 gap-1.5">
                            {(
                              [
                                { value: true, label: "Yes" },
                                { value: false, label: "No" },
                              ] as const
                            ).map((opt) => {
                              const active = Boolean(rule.value) === opt.value;
                              return (
                                <button
                                  key={opt.label}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    handleUpdateRule(index, {
                                      ...rule,
                                      value: opt.value,
                                    })
                                  }
                                  style={{
                                    borderWidth: "1px",
                                    borderStyle: "solid",
                                    borderColor: active
                                      ? "hsl(var(--primary))"
                                      : "hsl(var(--border))",
                                    backgroundColor: active
                                      ? "hsl(var(--primary) / 0.12)"
                                      : "transparent",
                                  }}
                                  className={`h-8 rounded-[10px] text-xs font-semibold transition-colors ${
                                    active
                                      ? "text-primary"
                                      : "text-muted-foreground hover:text-foreground"
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        ) : kind === "numeric" ? (
                          <input
                            type="number"
                            value={
                              rule.value === undefined || rule.value === null
                                ? ""
                                : String(rule.value)
                            }
                            onChange={(e) => {
                              const raw = e.target.value;
                              handleUpdateRule(index, {
                                ...rule,
                                value: raw === "" ? "" : Number(raw),
                              });
                            }}
                            placeholder="0"
                            className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs tabular-nums text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                          />
                        ) : (
                          <input
                            type="text"
                            dir={dir}
                            value={
                              rule.value === undefined || rule.value === null
                                ? ""
                                : String(rule.value)
                            }
                            onChange={(e) =>
                              handleUpdateRule(index, {
                                ...rule,
                                value: e.target.value,
                              })
                            }
                            placeholder={
                              previewLang === "ar" ? "القيمة..." : "Enter value..."
                            }
                            className="h-9 w-full rounded-[10px] border border-border bg-transparent px-3 text-xs text-foreground placeholder:text-muted-foreground outline-none transition-colors focus:border-primary"
                          />
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              <div className="flex items-center gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={handleAddRule}
                  style={{
                    borderWidth: "1px",
                    borderStyle: "solid",
                    borderColor: "hsl(var(--border))",
                    backgroundColor: "transparent",
                  }}
                  className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-semibold text-foreground transition-colors hover:border-foreground/30 hover:text-primary"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add rule</span>
                </button>
                {rules.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChange(null)}
                    style={{
                      borderWidth: "1px",
                      borderStyle: "solid",
                      borderColor: "hsl(var(--border))",
                      backgroundColor: "transparent",
                    }}
                    className="inline-flex h-8 items-center justify-center rounded-[10px] px-3 text-xs font-semibold text-rose-500 transition-colors hover:border-rose-500"
                  >
                    Clear
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
