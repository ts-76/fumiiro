import { useCallback, useEffect, useState, type RefObject } from "react";
import { Button } from "@astryxdesign/core/Button";
import { TextArea } from "@astryxdesign/core/TextArea";
import { TextInput } from "@astryxdesign/core/TextInput";
import { Plus } from "lucide-react";
import { request, type Data } from "./api";
import { useLoad } from "./workspace";

const limit = 2000;
type Policy = { purpose?: string; saved: string; text: string };

export function Policies({
  project,
  unsaved,
}: {
  project: string;
  unsaved: RefObject<boolean>;
}) {
  const { data, waiting } = useLoad(
    useCallback(() => request("profile", { project }), [project]),
  );
  return data ? (
    <Editor project={project} profile={data} unsaved={unsaved} />
  ) : (
    waiting
  );
}

function Editor({
  project,
  profile,
  unsaved,
}: {
  project: string;
  profile: Data<"profile">;
  unsaved: RefObject<boolean>;
}) {
  const [policies, set] = useState<Policy[]>(() => [
    { saved: profile.instructions, text: profile.instructions },
    ...profile.purposes.map((p) => ({
      purpose: p.purpose,
      saved: p.instructions,
      text: p.instructions,
    })),
  ]);
  const [name, rename] = useState("");
  const [problem, warn] = useState("");
  const dirty = policies.some((p) => p.text !== p.saved);
  useEffect(() => {
    unsaved.current = dirty;
    if (!dirty) return;
    const keep = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", keep);
    return () => removeEventListener("beforeunload", keep);
  }, [dirty, unsaved]);
  const update = (purpose: string | undefined, change: Partial<Policy>) =>
    set((all) =>
      all.map((p) => (p.purpose === purpose ? { ...p, ...change } : p)),
    );
  const [general, ...purposes] = policies;
  // The Worker passes at most three of the strongest tendencies to the model.
  const tendencies = profile.model?.tendencies.slice(0, 3) ?? [];
  return (
    <>
      <PolicyForm
        project={project}
        policy={general}
        title="プロジェクト全体"
        description="校正、レビュー、評価と、エージェントが書くときに使います。学習した傾向や参考文と食い違う場合は、ここに書いた内容を優先します。"
        placeholder={"例：結論から書く。\n「自分」という一人称は減らさない。"}
        update={(change) => update(undefined, change)}
      />
      {tendencies.length > 0 && (
        <article>
          <h2>学習した傾向</h2>
          <p>
            過去の選択から計算し、校正に使っているものです。合わないものは、打ち消す一文を上の方針に加えて保存してください。
          </p>
          <ul className="tendencies">
            {tendencies.map((t) => {
              const verb = t.weight > 0 ? "増や" : "減ら";
              const counter = t.label + "を" + verb + "さない。";
              return (
                <li key={t.label}>
                  <span>
                    {t.label}を{verb}す
                  </span>
                  <Button
                    size="sm"
                    label={"「" + counter + "」を方針に加える"}
                    isDisabled={
                      general.text.includes(counter) ||
                      general.text.length + counter.length + 1 > limit
                    }
                    onClick={() =>
                      update(undefined, {
                        text: [general.text.trimEnd(), counter]
                          .filter(Boolean)
                          .join("\n"),
                      })
                    }
                  >
                    {general.text.includes(counter) ? "追加済み" : "打ち消す"}
                  </Button>
                </li>
              );
            })}
          </ul>
        </article>
      )}
      <article>
        <h2>用途別の方針</h2>
        <p>
          お知らせやブログなど、書くものに応じて追加します。CLI では --purpose
          に用途名を指定すると、全体の方針と一緒に使われます。
        </p>
        <form
          className="add-purpose"
          onSubmit={(e) => {
            e.preventDefault();
            if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name))
              return warn("半角英数字、-、_ で64文字以内にしてください。");
            if (purposes.some((p) => p.purpose === name))
              return warn("同じ名前の用途があります。");
            set((all) => [...all, { purpose: name, saved: "", text: "" }]);
            rename("");
            warn("");
          }}
        >
          <TextInput
            label="用途名"
            value={name}
            placeholder="例：notice"
            onChange={(value) => {
              rename(value);
              warn("");
            }}
            status={problem ? { type: "error", message: problem } : undefined}
          />
          <Button
            type="submit"
            label="用途を追加"
            icon={<Plus size={15} />}
            isDisabled={!name}
          />
        </form>
      </article>
      {purposes.map((policy) => (
        <PolicyForm
          key={policy.purpose}
          project={project}
          policy={policy}
          title={policy.purpose!}
          description="空にして保存すると、この用途の方針はなくなります。"
          placeholder="例：構成も過去のお知らせに合わせる。"
          update={(change) => update(policy.purpose, change)}
        />
      ))}
    </>
  );
}

function PolicyForm({
  project,
  policy,
  title,
  description,
  placeholder,
  update,
}: {
  project: string;
  policy: Policy;
  title: string;
  description: string;
  placeholder: string;
  update: (change: Partial<Policy>) => void;
}) {
  const [saving, wait] = useState(false);
  const [error, fail] = useState("");
  const [done, finish] = useState(false);
  const { purpose, saved, text } = policy;
  const over = text.length > limit;
  const hint = "policy-" + (purpose ?? "");
  const save = async () => {
    wait(true);
    fail("");
    try {
      const { instructions } = await request("configure", {
        project,
        purpose,
        instructions: text,
        expected: saved,
      });
      update({ saved: instructions });
      finish(true);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  };
  return (
    <article>
      <form
        className="policy"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div>
          <h2>{title}</h2>
          <p id={hint}>{description}</p>
        </div>
        <TextArea
          label={title + "の文体方針"}
          isLabelHidden
          aria-describedby={hint}
          rows={purpose ? 3 : 6}
          placeholder={placeholder}
          value={text}
          isReadOnly={saving}
          onChange={(value) => {
            finish(false);
            update({ text: value });
          }}
          status={
            over
              ? { type: "error", message: limit + "文字以内にしてください。" }
              : undefined
          }
        />
        <footer>
          <span role={error ? "alert" : "status"}>
            {error ||
              (text !== saved
                ? "未保存の変更があります"
                : done && "保存しました")}
          </span>
          <small>
            {text.length.toLocaleString("ja-JP")} /{" "}
            {limit.toLocaleString("ja-JP")}
          </small>
          <Button
            type="submit"
            variant="primary"
            label={title + "の方針を保存"}
            isLoading={saving}
            isDisabled={text === saved || over}
          >
            保存
          </Button>
        </footer>
      </form>
    </article>
  );
}
