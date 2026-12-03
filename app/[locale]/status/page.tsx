import { Suspense } from "react";
import { connection } from "next/server";
import type { Metadata } from "next";
import { getLocale, getTranslations } from "next-intl/server";
import type { Locale } from "@/src/i18n/routing";
import { getDb } from "@/src/server/db";
import { latestZoneRisk, type ZoneRisk } from "@/src/server/risk/risk.repository";
import { formatDayTime, isolate } from "@/src/shared/format";
import { STALE_AFTER_MINUTES, dataAgeMinutes, isStale } from "@/src/shared/freshness";
import { formatReason, type ReasonTranslate } from "@/src/shared/reason";
import { HAZARDS, type Hazard } from "@/src/shared/risk";

// Check page for the team (not one of the app's main screens, so it is not
// in the menu): the newest risk job run, the 6 zones at horizon 0. In all
// three languages like every other page, with the same zone names, levels
// and reasons as the map.

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("status");
  return { title: t("title") }; // the layout adds " · NH-44 RouteGuard"
}

const LEVELS = ["low", "medium", "high"] as const;
const isLevel = (v: unknown): v is (typeof LEVELS)[number] => LEVELS.includes(v as never);
const isHazard = (v: unknown): v is Hazard => HAZARDS.includes(v as Hazard);

async function LatestRun() {
  await connection(); // read the database on every visit
  const t = await getTranslations("status");
  const tr = await getTranslations("risk");
  const treason = await getTranslations("reason");
  const tz = await getTranslations("zoneNames");
  const locale = (await getLocale()) as Locale;
  const translate: ReasonTranslate = (key, values) => treason(key as never, values as never);

  let data: ZoneRisk[];
  try {
    data = await latestZoneRisk(await getDb(), 0);
  } catch {
    return <p>{t("dbError")}</p>;
  }
  if (!data.length) return <p>{t("noRun")}</p>;

  const runAt = data[0].run_at;
  if (!runAt) return <p>{t("noTime")}</p>;
  // Rendered per visit (after connection()), so "now" is the visit time.
  const ageMin = dataAgeMinutes(runAt);
  const num = (v: number | null) => (v === null ? "–" : v.toFixed(2));

  return (
    <>
      <p>
        {t("lastRun", { time: isolate(formatDayTime(runAt, locale)), minutes: ageMin, model: isolate(data[0].model_version ?? "–") })}
      </p>
      {isStale(ageMin) && <p className="font-bold text-high-text">{t("stale", { minutes: STALE_AFTER_MINUTES })}</p>}
      {/* Scrolls sideways on a phone, so it can take keyboard focus. */}
      <div className="overflow-x-auto" tabIndex={0} role="region" aria-label={t("tableLabel")}>
        <table>
          <thead>
            <tr>
              <th>{t("colZone")}</th>
              <th>{t("colScore")}</th>
              <th>{t("colRange")}</th>
              <th>{t("colLevel")}</th>
              <th>{t("colHazard")}</th>
              <th>{t("colConfidence")}</th>
              <th>{t("colReason")}</th>
            </tr>
          </thead>
          <tbody>
            {data.map((r) => {
              const zoneKey = `z${r.zone_id}`;
              const reason = formatReason(
                {
                  reason: r.reason ?? "",
                  reason_code: r.reason_code,
                  reason_params: (r.reason_params ?? null) as Record<string, unknown> | null,
                  top_hazard: isHazard(r.top_hazard) ? r.top_hazard : null,
                },
                translate,
              );
              return (
                <tr key={r.zone_id}>
                  <td>
                    {tr("zoneTitle", {
                      zone: r.zone_id ?? "–",
                      name: tz.has(zoneKey as never) ? tz(zoneKey as never) : (r.zone_name ?? ""),
                    })}
                  </td>
                  <td dir="ltr">{num(r.overall)}</td>
                  <td dir="ltr" className="whitespace-nowrap">
                    {num(r.risk_low)}–{num(r.risk_high)}
                  </td>
                  <td>{isLevel(r.level) ? tr(`level.${r.level}`) : r.level}</td>
                  <td>{isHazard(r.top_hazard) ? tr(`hazard.${r.top_hazard}`) : t("none")}</td>
                  <td>{isLevel(r.confidence) ? tr(`confidence.${r.confidence}`) : r.confidence}</td>
                  <td>
                    <bdi>{reason.text}</bdi>
                    {reason.english && <span className="ms-2 text-xs text-secondary">{tr("englishTag")}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

export default async function StatusPage() {
  const t = await getTranslations("status");
  return (
    <div className="flex flex-col gap-2 text-sm [&_table]:mt-2 [&_td]:border [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:px-2 [&_th]:py-1 [&_th]:text-start">
      <h1 className="text-lg font-semibold">{t("title")}</h1>
      <p>{t("intro")}</p>
      <Suspense fallback={<p>{t("loading")}</p>}>
        <LatestRun />
      </Suspense>
    </div>
  );
}
