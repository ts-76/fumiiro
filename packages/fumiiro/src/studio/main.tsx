import { createRoot } from "react-dom/client";
import { useState, useEffect, useRef } from "react";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import "@astryxdesign/theme-neutral/theme.css";
import "@astryxdesign/theme-neutral/fonts.css";
import { neutralTheme } from "@astryxdesign/theme-neutral/built";
import { Theme } from "@astryxdesign/core/theme";
import { AppShell } from "@astryxdesign/core/AppShell";
import { SideNav, SideNavItem } from "@astryxdesign/core/SideNav";
import { TopNav } from "@astryxdesign/core/TopNav";
import { Button } from "@astryxdesign/core/Button";
import {
  LayoutDashboard,
  Library,
  History,
  PenLine,
  Terminal,
  LogOut,
  RefreshCw,
} from "lucide-react";
import { Brand } from "./brand";
import { request } from "./api";
import { Workspace, Guide } from "./workspace";
import "./studio.css";

const pages = ["概要", "参考文書", "採用履歴", "文体方針", "CLIで追加"];
const icons = [LayoutDashboard, Library, History, PenLine, Terminal];
const guidePage = pages.length - 1;
function Studio() {
  const [session, setSession] = useState<{
    email: string;
    projects: string[];
  }>();
  const [project, select] = useState("");
  const [page, show] = useState(0);
  const unsaved = useRef(false);
  const [menu, toggle] = useState(false);
  const [error, fail] = useState("");
  useEffect(() => {
    void (async () => {
      const { email } = await request("session", {});
      const { projects } = await request("projects", {});
      const last = sessionStorage.getItem("project:" + email);
      select(last && projects.includes(last) ? last : (projects[0] ?? ""));
      setSession({ email, projects });
    })().catch((e) => fail(e.message));
  }, []);
  if (!session)
    return (
      <div className="welcome">
        {error ? (
          <p role="alert">
            {error} <a href="/">再ログイン</a>
          </p>
        ) : (
          "読み込み中…"
        )}
      </div>
    );
  const { email, projects } = session;
  const guide = !project || page === guidePage;
  const leave = () => {
    if (
      unsaved.current &&
      !confirm("保存していない変更があります。破棄して移動しますか？")
    )
      return false;
    unsaved.current = false;
    return true;
  };
  const open = (n: number) => {
    if (leave()) show(n);
  };
  return (
    <AppShell
      variant="section"
      contentPadding={0}
      mobileNav={{ isOpen: menu, onOpenChange: toggle }}
      sideNav={
        <SideNav
          className="rail"
          style={{ width: 214 }}
          topContent={
            <div className="rail-head">
              <small>プロジェクト</small>
              {project ? (
                <div className="project">
                  <select
                    aria-label="プロジェクト"
                    value={project}
                    onChange={(e) => {
                      const name = e.target.value;
                      if (!leave()) return;
                      sessionStorage.setItem("project:" + email, name);
                      select(name);
                      open(0);
                      toggle(false);
                    }}
                  >
                    {projects.map((n) => (
                      <option key={n}>{n}</option>
                    ))}
                  </select>
                </div>
              ) : (
                <p>未登録</p>
              )}
            </div>
          }
          footer={
            <div className="account">
              <small>Cloudflare Access</small>
              <p>{email}</p>
              <p>{location.hostname}</p>
              <Button
                variant="ghost"
                isIconOnly
                label="ログアウト"
                icon={<LogOut size={16} />}
                onClick={() => {
                  sessionStorage.removeItem("project:" + email);
                  location.assign("/cdn-cgi/access/logout");
                }}
              />
            </div>
          }
        >
          {pages.map((label, i) => {
            const Icon = icons[i];
            return (
              (project || i === guidePage) && (
                <SideNavItem
                  key={label}
                  label={label}
                  size="sm"
                  icon={<Icon size={16} />}
                  isSelected={guide ? i === guidePage : page === i}
                  onClick={() => {
                    open(i);
                    toggle(false);
                  }}
                />
              )
            );
          })}
        </SideNav>
      }
      topNav={
        <TopNav
          heading={
            <div className="crumb">
              <Brand />
              <span>{guide ? "" : project}</span>
              <span>/</span>
              <h1>{guide ? "プロジェクトを追加" : pages[page]}</h1>
            </div>
          }
          endContent={
            <Button
              variant="ghost"
              isIconOnly
              label="更新"
              icon={<RefreshCw size={16} />}
              onClick={() => location.reload()}
            />
          }
        />
      }
    >
      <div className="workspace">
        {guide ? (
          <Guide />
        ) : (
          <Workspace
            key={project + ":" + page}
            project={project}
            page={page}
            open={open}
            unsaved={unsaved}
          />
        )}
      </div>
    </AppShell>
  );
}
createRoot(document.getElementById("root")!).render(
  <Theme theme={neutralTheme} mode="light">
    <Studio />
  </Theme>,
);
