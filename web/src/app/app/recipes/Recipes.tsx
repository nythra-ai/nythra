"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { RECIPE_TARGETS, RECIPE_TARGET_LABELS, RECIPE_TEMPLATE_CHARS, RECIPE_TEXT_LIMITS, checkRecipe, fillRecipe, recipeBlanks } from "@nythra/shared";
import type { Recipe, RecipeTarget, RecipesResponse } from "@nythra/shared";
import { BUILT_IN_RECIPES, RECIPE_WORKSPACE_LABELS } from "@/content/recipes";
import type { RecipeField } from "@/content/recipes";
import { apiGet, apiSend } from "@/lib/api";
import { handOffRecipe } from "@/lib/recipe-handoff";
import type { RecipeFill } from "@/lib/recipe-handoff";
import { useSignedIn } from "@/lib/me";
import tasks from "../tasks/tasks.module.css";
import styles from "./recipes.module.css";

/** The blanks of a recipe, then a button that opens the workspace with its form filled in. */
function UseRecipe({
  id,
  fields,
  workspace,
  fill,
  onClose,
}: {
  id: string;
  fields: RecipeField[];
  workspace: RecipeFill["to"];
  fill: (values: Record<string, string>) => RecipeFill;
  onClose: () => void;
}) {
  const router = useRouter();
  const [values, setValues] = useState<Record<string, string>>({});
  const complete = fields.every((field) => (values[field.name] ?? "").trim());
  return (
    <form
      className={styles.use}
      data-testid="recipe-use"
      onSubmit={(event) => {
        event.preventDefault();
        if (complete) handOffRecipe(fill(values), router.push);
      }}
    >
      {fields.map((field) => {
        const inputId = `${id}-${field.name.replace(/[^a-z0-9]+/gi, "-")}`;
        const common = {
          id: inputId,
          className: field.lines ? tasks.textarea : tasks.inputField,
          placeholder: field.placeholder,
          maxLength: field.lines ? 1200 : RECIPE_TEXT_LIMITS.valueChars,
          value: values[field.name] ?? "",
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((now) => ({ ...now, [field.name]: event.target.value })),
        };
        return (
          <div key={field.name} className={styles.field}>
            <label className={tasks.label} htmlFor={inputId}>
              {field.label}
            </label>
            {field.lines ? <textarea rows={3} {...common} /> : <input {...common} />}
          </div>
        );
      })}
      <div className={tasks.actions}>
        <button type="submit" className={tasks.primaryButton} disabled={!complete}>
          Open in {RECIPE_WORKSPACE_LABELS[workspace]}
        </button>
        <button type="button" className={tasks.button} onClick={onClose}>
          Cancel
        </button>
      </div>
      <p className={tasks.note}>Nothing runs yet: the form opens filled in, and you start it there.</p>
    </form>
  );
}

function RecipeEditor({
  recipe,
  onSaved,
  onCancel,
}: {
  recipe: Recipe | null;
  onSaved: () => Promise<void>;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(recipe?.title ?? "");
  const [target, setTarget] = useState<RecipeTarget>(recipe?.target ?? "research");
  const [template, setTemplate] = useState(recipe?.template ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const blanks = recipeBlanks(template);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    const checked = checkRecipe({ title, target, template });
    if (!checked.ok) {
      setError(checked.error);
      return;
    }
    setBusy(true);
    setError(null);
    const result = recipe
      ? await apiSend("PUT", `/recipes/${recipe.id}`, checked.recipe)
      : await apiSend("POST", "/recipes", checked.recipe);
    setBusy(false);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    await onSaved();
  }

  return (
    <form className={tasks.plan} onSubmit={save} data-testid="recipe-editor">
      <label className={tasks.label} htmlFor="recipe-title">
        Name
      </label>
      <input id="recipe-title" className={tasks.inputField} maxLength={RECIPE_TEXT_LIMITS.titleChars} value={title} onChange={(event) => setTitle(event.target.value)} />
      <label className={tasks.label} htmlFor="recipe-target">
        Opens in
      </label>
      <select id="recipe-target" className={styles.select} value={target} onChange={(event) => setTarget(event.target.value as RecipeTarget)}>
        {RECIPE_TARGETS.map((value) => (
          <option key={value} value={value}>
            {RECIPE_TARGET_LABELS[value]}
          </option>
        ))}
      </select>
      <label className={tasks.label} htmlFor="recipe-template">
        The question
      </label>
      <textarea
        id="recipe-template"
        className={tasks.textarea}
        rows={4}
        maxLength={RECIPE_TEMPLATE_CHARS[target]}
        placeholder="For example: How do {first tool} and {second tool} compare on price and privacy?"
        value={template}
        onChange={(event) => setTemplate(event.target.value)}
      />
      <p className={tasks.note}>
        Put {"{curly braces}"} around the parts that change each time; you fill them in when you use the recipe.
        {blanks.length > 0 && <> Blanks: {blanks.map((name) => `{${name}}`).join(", ")}.</>}
      </p>
      <div className={tasks.actions}>
        <button type="submit" className={tasks.primaryButton} disabled={busy}>
          {busy ? "Saving…" : recipe ? "Save changes" : "Save recipe"}
        </button>
        <button type="button" className={tasks.button} onClick={onCancel}>
          Cancel
        </button>
      </div>
      {error && (
        <p className={tasks.error} role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

export function Recipes() {
  const signedIn = useSignedIn();
  const [data, setData] = useState<RecipesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [using, setUsing] = useState<string | null>(null);
  const [editing, setEditing] = useState<"new" | string | null>(null);
  const router = useRouter();

  const apply = useCallback((result: Awaited<ReturnType<typeof apiGet<RecipesResponse>>>) => {
    if (result.ok) setData(result.data);
    else setError(result.error);
  }, []);
  const load = useCallback(async () => apply(await apiGet<RecipesResponse>("/recipes")), [apply]);

  useEffect(() => {
    if (signedIn !== null) void apiGet<RecipesResponse>("/recipes").then(apply);
  }, [signedIn, apply]);

  async function remove(id: string) {
    const result = await apiSend("DELETE", `/recipes/${id}`);
    if (!result.ok) setError(result.error);
    await load();
  }

  return (
    <div className={tasks.page}>
      <h1 className={tasks.title}>Recipes</h1>
      <p className={tasks.lead}>
        Questions you ask again and again, kept as templates. Using a recipe only fills in a workspace: you read it, press that
        workspace&apos;s own button and approve any plan, as always.
      </p>

      <section className={styles.section} aria-labelledby="my-recipes">
        <div className={styles.sectionHead}>
          <h2 id="my-recipes" className={tasks.sectionTitle}>
            Your recipes
          </h2>
          {data && (
            <span className={tasks.muted} data-testid="recipe-count">
              {data.recipes.length} of {data.limit}
            </span>
          )}
        </div>
        {error && (
          <p className={tasks.error} role="alert">
            {error}
          </p>
        )}
        {data && data.recipes.length === 0 && editing !== "new" && (
          <p className={tasks.note}>None yet. Write one below, or save a question from Research Desk with “Save as a recipe”.</p>
        )}
        {data && data.recipes.length > 0 && (
          <ul className={styles.list}>
            {data.recipes.map((recipe) => {
              const fields = recipeBlanks(recipe.template).map((name) => ({ name, label: name[0]!.toUpperCase() + name.slice(1), placeholder: "" }));
              const fill = (values: Record<string, string>): RecipeFill =>
                recipe.target === "research"
                  ? { to: "research", question: fillRecipe(recipe.template, values) }
                  : { to: "chat", prompt: fillRecipe(recipe.template, values) };
              return (
                <li key={recipe.id} className={styles.card} data-testid="my-recipe">
                  {editing === recipe.id ? (
                    <RecipeEditor
                      recipe={recipe}
                      onCancel={() => setEditing(null)}
                      onSaved={async () => {
                        setEditing(null);
                        await load();
                      }}
                    />
                  ) : (
                    <>
                      <p className={styles.where}>{RECIPE_TARGET_LABELS[recipe.target]}</p>
                      <h3 className={styles.cardTitle}>{recipe.title}</h3>
                      <p className={styles.template}>{recipe.template}</p>
                      {using === recipe.id ? (
                        <UseRecipe id={recipe.id} fields={fields} workspace={recipe.target} fill={fill} onClose={() => setUsing(null)} />
                      ) : (
                        <div className={tasks.actions}>
                          <button
                            type="button"
                            className={tasks.primaryButton}
                            onClick={() => (fields.length ? setUsing(recipe.id) : handOffRecipe(fill({}), router.push))}
                          >
                            Use
                          </button>
                          <button type="button" className={tasks.button} onClick={() => setEditing(recipe.id)}>
                            Edit
                          </button>
                          <button type="button" className={tasks.button} onClick={() => void remove(recipe.id)}>
                            Delete
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {signedIn !== null &&
          (editing === "new" ? (
            <RecipeEditor
              recipe={null}
              onCancel={() => setEditing(null)}
              onSaved={async () => {
                setEditing(null);
                await load();
              }}
            />
          ) : (
            <div className={tasks.actions}>
              <button type="button" className={tasks.button} onClick={() => setEditing("new")} disabled={Boolean(data && data.recipes.length >= data.limit)}>
                New recipe
              </button>
            </div>
          ))}
      </section>

      <section className={styles.section} aria-labelledby="built-in-recipes">
        <h2 id="built-in-recipes" className={tasks.sectionTitle}>
          Ready-made recipes
        </h2>
        <ul className={styles.grid}>
          {BUILT_IN_RECIPES.map((recipe) => (
            <li key={recipe.id} className={styles.card} data-testid="built-in-recipe" data-recipe={recipe.id}>
              <p className={styles.where}>{RECIPE_WORKSPACE_LABELS[recipe.workspace]}</p>
              <h3 className={styles.cardTitle}>{recipe.title}</h3>
              <p className={styles.summary}>{recipe.summary}</p>
              {using === recipe.id ? (
                <UseRecipe id={recipe.id} fields={recipe.fields} workspace={recipe.workspace} fill={recipe.fill} onClose={() => setUsing(null)} />
              ) : (
                <div className={tasks.actions}>
                  <button
                    type="button"
                    className={tasks.button}
                    onClick={() => (recipe.fields.length ? setUsing(recipe.id) : handOffRecipe(recipe.fill({}), router.push))}
                  >
                    Use this recipe
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
