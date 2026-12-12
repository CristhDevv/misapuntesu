"use client";

import type { CSSProperties } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  SOLAR_WARP_STORAGE_KEY,
  buildSolarPlanets,
  computeSolarSunSummary,
  describeMastery,
  formatNextDue,
  type SolarPlanet,
  type SolarSubjectInput,
} from "@/lib/solar-system";
import { formatGrade } from "@/lib/utils";

interface SubjectsSolarSystemProps {
  subjects: SolarSubjectInput[];
  semesterLabel?: string;
}

interface WarpState {
  x: number;
  y: number;
  color: string;
}

export function SubjectsSolarSystem({ subjects, semesterLabel }: SubjectsSolarSystemProps) {
  const router = useRouter();
  const planets = useMemo(() => buildSolarPlanets(subjects), [subjects]);
  const sun = useMemo(() => computeSolarSunSummary(subjects), [subjects]);
  const [warp, setWarp] = useState<WarpState | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, []);

  const handleTravel = (planet: SolarPlanet, el: HTMLElement) => {
    if (warp) return;
    try {
      window.sessionStorage.setItem(SOLAR_WARP_STORAGE_KEY, planet.color);
    } catch {
      /* almacenamiento no disponible */
    }
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) {
      router.push(`/subjects/${planet.id}`);
      return;
    }
    const rect = el.getBoundingClientRect();
    setWarp({
      x: Math.round(rect.left + rect.width / 2),
      y: Math.round(rect.top + rect.height / 2),
      color: planet.color,
    });
    timerRef.current = window.setTimeout(() => {
      router.push(`/subjects/${planet.id}`);
    }, 540);
  };

  return (
    <section
      data-testid="solar-system"
      className="relative rounded-[2rem] overflow-hidden border border-white/10 shadow-xl pb-4"
      style={{
        background:
          "radial-gradient(ellipse at 50% 38%, #1d1b3f 0%, #0c0c1b 62%, #05050c 100%)",
      }}
    >
      <div aria-hidden="true" className="solar-stars" />
      <div aria-hidden="true" className="solar-stars-twinkle" />

      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 px-5 pt-5 sm:px-7 sm:pt-6">
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">
            Tu sistema de materias
          </p>
          <p className="text-xs text-white/80">
            Toca un planeta para viajar a su materia.
          </p>
        </div>
        {semesterLabel && (
          <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-white/10 text-white border border-white/15">
            {semesterLabel}
          </span>
        )}
      </div>

      <div className="relative z-10 px-3 sm:px-6 pt-2 pb-8">
        <div className="solar-stage relative mx-auto w-full max-w-[640px] aspect-square">
          {planets.map((planet) => (
            <div
              key={`ring-${planet.id}`}
              aria-hidden="true"
              className="solar-orbit-ring"
              style={{
                width: `${planet.orbitDiameterPct}%`,
                height: `${planet.orbitDiameterPct}%`,
                left: `${(100 - planet.orbitDiameterPct) / 2}%`,
                top: `${(100 - planet.orbitDiameterPct) / 2}%`,
              }}
            />
          ))}

          {/* Sol: promedio general del semestre */}
          <div
            data-testid="solar-sun"
            className="solar-sun absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full flex flex-col items-center justify-center text-center"
            style={{
              width: "19cqw",
              height: "19cqw",
              background:
                "radial-gradient(circle at 35% 30%, #fff3b0 0%, #ffc13b 38%, #ff8a00 72%, #e8590c 100%)",
              color: "#2b1400",
            }}
          >
            <span className="font-bold leading-none" style={{ fontSize: "5.2cqw" }}>
              {sun.average !== null ? formatGrade(sun.average) : "—"}
            </span>
            <span className="font-semibold leading-tight" style={{ fontSize: "2.4cqw" }}>
              Promedio
            </span>
          </div>

          {planets.map((planet) => {
            const spinVars = {
              "--a": `${planet.startAngleDeg}deg`,
              "--dur": `${planet.orbitSeconds}s`,
            } as CSSProperties;
            const size = planet.planetSizePct;
            const sphere: CSSProperties = {
              background: `radial-gradient(circle at 32% 28%, rgba(255,255,255,0.88) 0%, ${planet.color} 34%, color-mix(in srgb, ${planet.color} 42%, #000) 100%)`,
              boxShadow: `0 0 26px ${planet.color}77, inset -5px -7px 12px rgba(0,0,0,0.38)`,
            };

            return (
              <div
                key={planet.id}
                className="solar-orbit-spin"
                style={{
                  ...spinVars,
                  width: `${planet.orbitDiameterPct}%`,
                  height: `${planet.orbitDiameterPct}%`,
                  left: `${(100 - planet.orbitDiameterPct) / 2}%`,
                  top: `${(100 - planet.orbitDiameterPct) / 2}%`,
                  inset: "auto",
                }}
              >
                <div
                  className="absolute left-1/2 top-0"
                  style={{
                    width: `${size}cqw`,
                    height: `${size}cqw`,
                    transform: "translate(-50%, -50%)",
                  }}
                >
                  <div className="solar-counter w-full h-full relative" style={spinVars}>
                    <div
                      className="solar-planet-in w-full h-full relative group"
                      style={{ "--stagger": planet.orbitIndex } as CSSProperties}
                    >
                      <button
                        type="button"
                        data-testid="solar-planet"
                        data-subject-id={planet.id}
                        aria-label={`Viajar a ${planet.name}: ${planet.masteryPct}% del temario dominado`}
                        onClick={(e) => handleTravel(planet, e.currentTarget)}
                        className="solar-planet-btn relative w-full h-full rounded-full flex items-center justify-center cursor-pointer focus:outline-hidden"
                        style={sphere}
                      >
                        <span style={{ fontSize: `${size * 0.5}cqw`, lineHeight: 1 }}>
                          {planet.emoji}
                        </span>

                        {/* Anillo de dominio del temario */}
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 100 100"
                          className="absolute pointer-events-none -rotate-90"
                          style={{ inset: "-10%", width: "120%", height: "120%" }}
                        >
                          <circle
                            cx="50"
                            cy="50"
                            r="46"
                            fill="none"
                            stroke="rgba(255,255,255,0.2)"
                            strokeWidth="3.2"
                            pathLength={100}
                          />
                          <circle
                            className="solar-ring-progress"
                            cx="50"
                            cy="50"
                            r="46"
                            fill="none"
                            stroke="#ffffff"
                            strokeWidth="3.6"
                            strokeLinecap="round"
                            pathLength={100}
                            style={{ "--pct": planet.masteryPct } as CSSProperties}
                          />
                        </svg>
                      </button>

                      {/* Lunas: entregas pendientes */}
                      {planet.moonCount > 0 && (
                        <div
                          aria-hidden="true"
                          className="solar-moons absolute pointer-events-none"
                          style={{ inset: "-26%" }}
                        >
                          {Array.from({ length: planet.moonCount }).map((_, i) => (
                            <span
                              key={i}
                              className="absolute inset-0"
                              style={{
                                transform: `rotate(${(360 / planet.moonCount) * i}deg)`,
                              }}
                            >
                              <span
                                className="absolute left-1/2 top-0 w-1.5 h-1.5 -translate-x-1/2 rounded-full"
                                style={{
                                  backgroundColor: "#ffffff",
                                  boxShadow: "0 0 8px 2px rgba(255,255,255,0.75)",
                                }}
                              />
                            </span>
                          ))}
                        </div>
                      )}

                      {/* Cometa: próxima entrega en 7 días o menos */}
                      {planet.hasComet && (
                        <span
                          data-testid="solar-comet"
                          className="absolute -top-2 -right-3 px-1.5 py-0.5 rounded-full text-[10px] font-bold whitespace-nowrap pointer-events-none"
                          style={{ backgroundColor: "#ffd60a", color: "#1c1c1e" }}
                        >
                          ☄️ {formatNextDue(planet.nextDueDays)}
                        </span>
                      )}

                      {/* Nombre del planeta */}
                      <span
                        className="absolute left-1/2 top-full -translate-x-1/2 mt-1.5 text-center pointer-events-none w-[72px]"
                        style={{ textShadow: "0 1px 6px rgba(0,0,0,0.9)" }}
                      >
                        <span className="block text-[11px] font-bold leading-tight text-white line-clamp-2">
                          {planet.name}
                        </span>
                        <span className="block text-[10px] font-semibold text-white/80">
                          {planet.masteryPct}%
                        </span>
                      </span>

                      {/* Tarjeta emergente (escritorio) */}
                      <div
                        className="hidden md:block absolute left-1/2 bottom-full mb-3 w-52 -translate-x-1/2 rounded-2xl p-3 text-left opacity-0 group-hover:opacity-100 transition-opacity duration-200 pointer-events-none z-30 shadow-2xl"
                        style={{ backgroundColor: "#ffffff", color: "#1c1c1e" }}
                      >
                        <p className="text-xs font-bold leading-tight">{planet.name}</p>
                        <p className="text-[11px] mt-1" style={{ color: "#48484a" }}>
                          {describeMastery(planet.masteryPct)} · {planet.topicsMastered}/
                          {planet.topicsTotal} temas
                        </p>
                        <p className="text-[11px]" style={{ color: "#48484a" }}>
                          {planet.pendingTasks}{" "}
                          {planet.pendingTasks === 1 ? "entrega pendiente" : "entregas pendientes"}
                        </p>
                        {planet.nextDueTitle && (
                          <p className="text-[11px] font-semibold mt-1 line-clamp-2">
                            Próxima: {planet.nextDueTitle} ({formatNextDue(planet.nextDueDays)})
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="relative z-10 flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 px-5 text-[11px] font-medium text-white/80">
        <span>◯ Anillo: temario dominado</span>
        <span>● Lunas: entregas pendientes</span>
        <span>☄️ Cometa: próxima entrega (7 días)</span>
      </div>

      {warp && (
        <div
          aria-hidden="true"
          data-testid="solar-warp-overlay"
          className="solar-warp-overlay fixed inset-0 z-[90]"
          style={
            {
              "--wx": `${warp.x}px`,
              "--wy": `${warp.y}px`,
              "--wc": warp.color,
            } as CSSProperties
          }
        />
      )}
    </section>
  );
}
