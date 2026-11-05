"use client";

import { useId } from "react";
import { gsap } from "gsap";

// Coordinates follow each background's lane perspective. SVG slice and CSS cover
// use the same center anchor so paths stay registered when the viewport changes.
const TRACKS = {
  light: [
    "M 1660 1165 C 1050 1108 430 1004 174 806 C 100 714 480 697 1115 686 C 1400 682 1440 667 1255 669",
    "M 1650 1040 C 1060 1006 500 906 416 786 C 363 709 760 700 1215 687 C 1405 682 1400 674 1280 674",
    "M 1650 942 C 1220 919 787 851 757 774 C 734 717 1010 707 1280 688 C 1408 680 1370 675 1295 675",
  ],
  dark: [
    "M 1650 1220 C 1000 1175 400 1060 184 832 C 125 744 580 739 1185 716 C 1455 705 1410 691 1300 696",
    "M 1650 1085 C 1080 1046 450 947 355 808 C 304 737 800 731 1220 712 C 1415 703 1400 695 1308 697",
    "M 1650 974 C 1230 953 760 880 667 789 C 620 742 1020 729 1280 712 C 1410 704 1380 698 1310 699",
  ],
};
const PACKETS = [
  { lane: 0, duration: 4.8, phase: 0.18, secondary: false },
  { lane: 1, duration: 5.9, phase: 0.44, secondary: false },
  { lane: 2, duration: 4.3, phase: 0.71, secondary: false },
  { lane: 0, duration: 4.8, phase: 0.68, secondary: true },
  { lane: 1, duration: 5.9, phase: 0.94, secondary: true },
  { lane: 2, duration: 4.3, phase: 0.21, secondary: true },
];
const TRAIL = [
  { length: 0.20, width: 22, opacity: 0.38, glow: true },
  { length: 0.16, width: 6, opacity: 0.18, glow: false },
  { length: 0.11, width: 5, opacity: 0.35, glow: false },
  { length: 0.07, width: 4, opacity: 0.65, glow: false },
  { length: 0.025, width: 3, opacity: 1, glow: false },
  { length: 0.001, width: 7, opacity: 1, glow: false },
];

export function LoginTrackLights() {
  const uid = useId().replace(/:/g, "");
  return (
    <div className="login-light-trail" aria-hidden="true">
      {(["light", "dark"] as const).map((theme) => (
        <svg key={theme} className={`login-track-svg login-track-svg-${theme}`}
          viewBox="0 0 1600 1143" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false">
          <defs>
            <filter id={`${uid}-${theme}-glow`} x="-20%" y="-40%" width="140%" height="180%">
              <feGaussianBlur stdDeviation="4" />
            </filter>
            {TRACKS[theme].map((d, index) => (
              <path key={index} id={`${uid}-${theme}-${index}`} data-track-lane d={d} pathLength="1" />
            ))}
            <radialGradient id={`${uid}-${theme}-aura`}>
              <stop offset="0" stopColor="#29c9ff" stopOpacity="0.52" />
              <stop offset="0.5" stopColor="#258bff" stopOpacity="0.15" />
              <stop offset="1" stopColor="#258bff" stopOpacity="0" />
            </radialGradient>
          </defs>
          <ellipse className="login-track-aura" cx="850" cy="790" rx="680" ry="180"
            fill={`url(#${uid}-${theme}-aura)`} data-light-aura />
          <g className="login-energy-waves">
            {[0, 1, 2].map((index) => (
              <ellipse key={index} cx={theme === "light" ? 1265 : 1305} cy={theme === "light" ? 680 : 707}
                rx="18" ry="5" opacity="0" strokeWidth="1.6" data-light-wave data-phase={index / 3} />
            ))}
          </g>
          {TRACKS[theme].map((_, index) => (
            <use key={index} href={`#${uid}-${theme}-${index}`} className="login-lane-scan"
              strokeWidth="2" strokeDasharray="1 1" strokeDashoffset="1" opacity="0" data-lane-scan data-phase={index * 0.13} />
          ))}
          {PACKETS.map(({ lane, duration, phase, secondary }, index) => (
            <g key={index} data-light-packet data-duration={duration} data-phase={phase}
              className={secondary ? "login-packet-secondary" : "login-packet-primary"}>
              {TRAIL.map(({ length, width, opacity, glow }, segment) => (
                <use key={length} href={`#${uid}-${theme}-${lane}`} data-trail-length={length}
                  className={segment >= 4 ? "login-light-core" : "login-light-tail"}
                  strokeWidth={secondary ? width * 0.65 : width} opacity={opacity} strokeLinecap="round"
                  strokeDasharray={`${length} ${2 - length}`} strokeDashoffset={length - phase}
                  filter={glow ? `url(#${uid}-${theme}-glow)` : undefined} />
              ))}
            </g>
          ))}
          <g className="login-track-sparks">
            {Array.from({ length: 18 }, (_, index) => (
              <g key={index} data-light-spark data-lane={index % 3} data-phase={((index * 7) % 18) / 18} opacity="0">
                <circle r={index % 4 === 0 ? 2.6 : 1.5} />
                {index % 4 === 0 && <path d="M -7 0 H 7 M 0 -7 V 7" strokeWidth="0.8" />}
              </g>
            ))}
          </g>
        </svg>
      ))}
    </div>
  );
}

/** GSAP writes dash offsets directly; no React render or layout read per frame. */
export function animateTrackLights(root: HTMLElement) {
  const timelines = Array.from(root.querySelectorAll<SVGGElement>("[data-light-packet]")).map((packet) => {
    const duration = Number(packet.dataset.duration);
    const phase = Number(packet.dataset.phase);
    const strokes = packet.querySelectorAll<SVGUseElement>("[data-trail-length]");
    const timeline = gsap.timeline({ repeat: -1 });
    timeline.fromTo(strokes, {
      attr: { "stroke-dashoffset": (_: number, target: SVGUseElement) => Number(target.dataset.trailLength) },
    }, {
      attr: { "stroke-dashoffset": (_: number, target: SVGUseElement) => Number(target.dataset.trailLength) - 1 },
      duration, ease: "none",
    }, 0)
      .fromTo(packet, { opacity: 0 }, { opacity: 1, duration: 0.25, ease: "sine.out" }, 0)
      .to(packet, { opacity: 0, duration: 0.4, ease: "sine.in" }, duration - 0.4)
      .progress(phase);
    return timeline;
  });

  root.querySelectorAll<SVGSVGElement>(".login-track-svg").forEach((svg) => {
    const aura = svg.querySelector("[data-light-aura]");
    if (aura) timelines.push(gsap.timeline({ repeat: -1, yoyo: true })
      .fromTo(aura, { opacity: 0.30, scale: 0.94, svgOrigin: "850 790" },
        { opacity: 0.85, scale: 1.08, duration: 3.4, ease: "sine.inOut" }));

    svg.querySelectorAll<SVGElement>("[data-light-wave]").forEach((wave) => {
      timelines.push(gsap.timeline({ repeat: -1, repeatDelay: 0.6 })
        .fromTo(wave, { attr: { rx: 18, ry: 5 }, opacity: 0.9 },
          { attr: { rx: 180, ry: 45 }, opacity: 0, duration: 3.2, ease: "power1.out" })
        .progress(Number(wave.dataset.phase)));
    });

    svg.querySelectorAll<SVGElement>("[data-lane-scan]").forEach((scan) => {
      timelines.push(gsap.timeline({ repeat: -1, repeatDelay: 4.6 })
        .fromTo(scan, { attr: { "stroke-dashoffset": 1 }, opacity: 0 },
          { attr: { "stroke-dashoffset": 0 }, opacity: 0.8, duration: 1.6, ease: "power2.out" })
        .to(scan, { opacity: 0, duration: 1.1 })
        .progress(Number(scan.dataset.phase)));
    });

    const lanes = svg.querySelectorAll<SVGPathElement>("[data-track-lane]");
    svg.querySelectorAll<SVGGElement>("[data-light-spark]").forEach((spark, index) => {
      const lane = lanes[Number(spark.dataset.lane)];
      const point = lane.getPointAtLength(lane.getTotalLength() * (0.22 + ((index * 11) % 18) / 32));
      const duration = 2.4 + (index % 5) * 0.35;
      timelines.push(gsap.timeline({ repeat: -1, repeatDelay: 0.4 })
        .fromTo(spark, { x: point.x, y: point.y, scale: 0.4, opacity: 0 },
          { y: point.y - 35 - (index % 4) * 10, x: point.x + 12, scale: 1, duration, ease: "none" }, 0)
        .to(spark, { opacity: 0.9, duration: 0.35 }, 0.1)
        .to(spark, { opacity: 0, duration: 0.65 }, duration - 0.65)
        .progress(Number(spark.dataset.phase)));
    });
  });
  return { paused: (value: boolean) => { timelines.forEach((timeline) => timeline.paused(value)); } };
}
