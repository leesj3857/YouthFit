"use client";

import { useEffect, useRef, useState } from "react";
import { ExternalLink, ShieldAlert, X } from "lucide-react";
import type { Recommendation } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { CategoryIcon } from "@/components/catalog-icons";
import { LINK_LABEL, deadline, eligibilityChips, safeUrl } from "./recommendation";
import { cn } from "@/lib/utils";

type Frame = { state: "checking" } | { state: "ok"; url: string } | { state: "blocked"; reason?: string };

/** 같은 주소는 다시 묻지 않는다 */
const frameCache = new Map<string, Frame>();

async function checkFrame(url: string): Promise<Frame> {
  const hit = frameCache.get(url);
  if (hit) return hit;
  try {
    const r = await fetch(`/api/frame-check?url=${encodeURIComponent(url)}`);
    const d = (await r.json()) as { embeddable: boolean; reason?: string; url?: string };
    const f: Frame = d.embeddable ? { state: "ok", url: d.url ?? url } : { state: "blocked", reason: d.reason };
    frameCache.set(url, f);
    return f;
  } catch {
    return { state: "blocked", reason: "error" };
  }
}

const BLOCK_TEXT: Record<string, string> = {
  "frame-options": "이 사이트는 보안 설정 때문에 다른 화면 안에서 열 수 없어요.",
  csp: "이 사이트는 보안 설정 때문에 다른 화면 안에서 열 수 없어요.",
  http: "이 사이트는 보안 연결(https)을 쓰지 않아 여기서는 미리 볼 수 없어요.",
  error: "지금은 사이트를 미리 볼 수 없어요.",
};

/**
 * 추천 카드를 누르면 열리는 패널.
 * 데스크톱: 화면 오른쪽에 붙고 대화는 왼쪽으로 비켜난다 (대화는 계속 쓸 수 있음).
 * 모바일: 아래에서 올라오는 시트.
 * 위쪽은 공고 DB 값으로 만든 요약, 아래쪽은 공식 페이지 미리보기(넣을 수 있는 사이트만).
 */
export function PolicyPanel({ item, onClose }: { item: Recommendation | null; onClose: () => void }) {
  const [frame, setFrame] = useState<Frame>({ state: "checking" });
  const [loaded, setLoaded] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const p = item?.policy;
  const url = p ? safeUrl(p.official_url) : null;

  // 정책이 바뀔 때마다 미리보기 가능 여부 확인
  useEffect(() => {
    setLoaded(false);
    if (!url) {
      setFrame({ state: "blocked", reason: "error" });
      return;
    }
    let alive = true;
    setFrame(frameCache.get(url) ?? { state: "checking" });
    void checkFrame(url).then((f) => alive && setFrame(f));
    return () => {
      alive = false;
    };
  }, [url]);

  // Esc 로 닫기, 열릴 때 닫기 버튼에 포커스
  useEffect(() => {
    if (!item) return;
    closeRef.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [item, onClose]);

  // 모바일 시트가 떠 있는 동안 뒤 화면이 스크롤되지 않게
  useEffect(() => {
    if (!item || window.matchMedia("(min-width: 1024px)").matches) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [item]);

  const open = !!item;

  return (
    <>
      {/* 모바일: 뒤 배경 */}
      <div
        aria-hidden
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-40 bg-black/30 transition-opacity duration-300 lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      />
      <aside
        role="dialog"
        aria-label={p ? `${p.name} 자세히 보기` : "정책 자세히 보기"}
        aria-hidden={!open}
        className={cn(
          "fixed z-50 flex flex-col bg-background shadow-[0_-8px_32px_-8px_rgba(0,0,0,0.25)] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
          // 모바일: 아래 시트
          "inset-x-0 bottom-0 h-[92svh] rounded-t-[24px]",
          open ? "translate-y-0" : "translate-y-full",
          // 데스크톱: 오른쪽 패널
          "lg:inset-x-auto lg:top-0 lg:right-0 lg:h-svh lg:w-[min(560px,45vw)] lg:rounded-none lg:border-l lg:border-grey-100 lg:shadow-[-8px_0_32px_-12px_rgba(0,0,0,0.15)]",
          open ? "lg:translate-x-0 lg:translate-y-0" : "lg:translate-x-full lg:translate-y-0",
        )}
      >
        {p && item && (
          <>
            {/* 상단 바 */}
            <div className="relative flex h-14 shrink-0 items-center border-b border-grey-100 px-5">
              <span className="mx-auto h-1 w-10 rounded-full bg-grey-200 lg:hidden" aria-hidden />
              <div className="absolute left-5 hidden min-w-0 lg:block">
                <p className="truncate text-[13px] text-grey-500">{p.org_name ?? "정책 자세히 보기"}</p>
              </div>
              <div className="absolute right-3 flex items-center gap-1">
                {url && (
                  <a
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="pressable flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[13px] font-semibold text-brand hover:bg-brand-soft"
                  >
                    새 창으로 열기
                    <ExternalLink className="size-3.5" strokeWidth={2.4} />
                  </a>
                )}
                <button
                  ref={closeRef}
                  type="button"
                  onClick={onClose}
                  aria-label="닫기"
                  className="pressable flex size-9 items-center justify-center rounded-full text-grey-600 hover:bg-grey-100"
                >
                  <X className="size-5" />
                </button>
              </div>
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
              <Summary item={item} />

              {/* 공식 페이지 미리보기 */}
              <div className="flex min-h-[60svh] flex-1 flex-col border-t border-grey-100 bg-grey-50">
                {frame.state === "checking" && <FrameSkeleton text="공식 페이지를 불러오는 중이에요" />}
                {frame.state === "ok" && (
                  <div className="relative flex flex-1 flex-col">
                    {!loaded && <FrameSkeleton text="공식 페이지를 불러오는 중이에요" overlay />}
                    <iframe
                      key={frame.url}
                      src={frame.url}
                      title={`${p.name} 공식 페이지`}
                      onLoad={() => setLoaded(true)}
                      referrerPolicy="no-referrer"
                      className="min-h-[60svh] w-full flex-1 bg-white"
                    />
                    <p className="shrink-0 px-5 py-2 text-[11px] text-grey-400">
                      화면이 비어 있거나 신청이 안 되면 위의 “새 창으로 열기”를 눌러주세요.
                    </p>
                  </div>
                )}
                {frame.state === "blocked" && (
                  <div className="m-5 flex flex-col items-center rounded-2xl bg-background px-6 py-10 text-center">
                    <span className="flex size-11 items-center justify-center rounded-full bg-grey-100 text-grey-500">
                      <ShieldAlert className="size-5" />
                    </span>
                    <p className="mt-3 text-[15px] font-semibold text-grey-800">
                      {url ? "새 창에서 열어 확인해주세요" : "등록된 공식 링크가 없어요"}
                    </p>
                    {url && <p className="mt-1 break-keep text-[13px] leading-relaxed text-grey-500">{BLOCK_TEXT[frame.reason ?? "error"] ?? BLOCK_TEXT.error}</p>}
                    {url && (
                      <a
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="pressable mt-5 flex items-center gap-1.5 rounded-full bg-brand px-5 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-strong"
                      >
                        {LINK_LABEL[p.url_source] ?? "공식 페이지"} 열기
                        <ExternalLink className="size-4" strokeWidth={2.4} />
                      </a>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </aside>
    </>
  );
}

/** 공고 DB 값으로 만든 요약 (링크·기간·자격은 DB, 이유·확인할 점은 문구) */
function Summary({ item }: { item: Recommendation }) {
  const p = item.policy;
  const dl = deadline(p);
  const period =
    p.apply_start || p.apply_end ? `${formatDate(p.apply_start) ?? "?"} ~ ${formatDate(p.apply_end) ?? "?"}` : null;
  return (
    <div className="px-5 pt-5 pb-6">
      <div className="flex items-start gap-3.5">
        <CategoryIcon categories={p.categories} />
        <div className="min-w-0 flex-1">
          <p className="text-[13px]">
            <span className={cn("font-semibold", dl.tone)}>{dl.label}</span>
            {p.categories[0] && <span className="text-grey-400"> · {p.categories.join(", ")}</span>}
          </p>
          <h2 className="mt-0.5 text-[19px] font-bold leading-snug text-grey-900">{p.name}</h2>
          {p.org_name && <p className="mt-0.5 text-[13px] text-grey-500">{p.org_name}</p>}
        </div>
      </div>

      <dl className="mt-5 grid grid-cols-[72px_1fr] gap-x-3 gap-y-2 text-[14px]">
        <dt className="text-grey-500">신청 기간</dt>
        <dd className="text-grey-800">{period ?? "공고에서 확인"}</dd>
        {p.biz_end && (
          <>
            <dt className="text-grey-500">사업 종료</dt>
            <dd className="text-grey-800">{formatDate(p.biz_end)}</dd>
          </>
        )}
        <dt className="text-grey-500">자격</dt>
        <dd className="flex flex-wrap gap-1">
          {eligibilityChips(p).map((c) => (
            <span
              key={c.text}
              className={cn("rounded-md px-1.5 py-0.5 text-[12px] font-medium", c.warn ? "bg-[#fff4e5] text-[#fe9800]" : "bg-grey-100 text-grey-600")}
            >
              {c.text}
            </span>
          ))}
        </dd>
      </dl>

      <div className="mt-5 rounded-2xl bg-brand-soft/60 px-4 py-3.5">
        <p className="text-[12px] font-semibold text-brand">추천 이유</p>
        <p className="mt-1 text-[14px] leading-relaxed text-grey-800">{item.reason}</p>
      </div>

      {item.check_points.length > 0 && (
        <div className="mt-3 rounded-2xl bg-grey-50 px-4 py-3.5">
          <p className="text-[12px] font-semibold text-grey-600">신청 전에 확인하세요</p>
          <ul className="mt-1.5 space-y-1.5">
            {item.check_points.map((c) => (
              <li key={c} className="flex gap-2 text-[14px] leading-snug text-grey-700">
                <span aria-hidden className="mt-[3px] size-3.5 shrink-0 rounded-[4px] border-[1.5px] border-grey-300" />
                {c}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

function FrameSkeleton({ text, overlay }: { text: string; overlay?: boolean }) {
  return (
    <div className={cn("flex flex-1 flex-col items-center justify-center gap-3 py-16", overlay && "absolute inset-0 z-10 bg-grey-50")}>
      <span className="size-6 animate-spin rounded-full border-2 border-grey-200 border-t-brand" aria-hidden />
      <p className="text-[13px] text-grey-500">{text}</p>
    </div>
  );
}
