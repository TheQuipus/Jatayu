"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { usePathname } from "next/navigation";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import styles from "./Problem.module.css";
import HeroLines from "../ui/HeroLines";

// Register ScrollTrigger plugin client-side
if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

// EDITABLE DATA CONFIGURATION AT THE TOP
const PROBLEM_TITLE_MUTED_CLASS = "problemTitleMuted";

function formatDefaultTitle(lines: string[]): string {
  const formattedLines = lines.map((line) => line.trim().toUpperCase());

  if (formattedLines.length <= 1) {
    return formattedLines[0] ?? "";
  }

  const head = formattedLines[0];
  const tail = formattedLines.slice(1).join("<br />");
  return `${head}<br /><span class="${PROBLEM_TITLE_MUTED_CLASS}">${tail}</span>`;
}

function formatQuoteTitleLines(lines: string[]): string {
  const formattedLines = lines.map((line) => line.trim().toUpperCase());

  if (formattedLines.length <= 2) {
    return formattedLines.join("<br />");
  }

  const head = formattedLines.slice(0, 2).join("<br />");
  const tail = formattedLines.slice(2).join("<br />");
  return `${head}<br /><span class="${PROBLEM_TITLE_MUTED_CLASS}">${tail}</span>`;
}

const CONFIG = {
  defaultText: {
    eyebrow: "Empathy",
    kicker: "(Bespoke consultation for each life stage)",
    title: formatDefaultTitle(["IMPORTANT DECISIONS", "should not", "feel lonely."]),
    desc: "Discover how our creative vision transforms ideas into powerful, conversion-driven brand experiences that truly stand out.",
  },
  cards: [
    {
      label: "For Students",
      title: "Student",
      quote: "I need | guidance, | but | I don't know | who to ask.",
      desc: "Career, admissions, exams, higher education, and mentorship decisions become easier.",
      image: "/assets/student.png",
    },
    {
      label: "Young Professionals",
      title: "Young Professional",
      quote: "I want to | grow, | but | I need | clarity.",
      desc: "Career, salary, finance, technology, and personal development decisions become easier.",
      image: "/assets/youngpro.png",
    },
    {
      label: "Founders",
      title: "Founder",
      quote: "I need | sharp advice | without | wasting | months.",
      desc: "Fundraising, GTM, legal, hiring, and investor readiness decisions become easier.",
      image: "/assets/legal.png",
    },
    {
      label: "SMB Owners",
      title: "Business",
      quote: "I need | trusted | help, not | confusing jargon.",
      desc: "Tax, legal, accounting, marketing, and business growth decisions become easier.",
      image: "/assets/SMB.png",
    },
    {
      label: "Creators",
      title: "Creator",
      quote: "My audience | trusts me, | but | monetization | is broken.",
      desc: "Consultations, events, tickets, memberships, and knowledge monetization decisions become easier.",
      image: "/assets/creator.png",
    },
    {
      label: "Enterprises",
      title: "Enterprise",
      quote: "Our teams | need expert | access at | scale.",
      desc: "Learning, coaching, mentorship, development, and enterprise expert access become easier.",
      image: "/assets/enterprise.png",
    },
  ],
};

function formatQuote(quote: string): string {
  let lines: string[];
  if (quote.includes("|")) {
    lines = quote.split("|");
  } else if (quote.includes("<br />")) {
    lines = quote.split("<br />");
  } else if (quote.includes("\n")) {
    lines = quote.split("\n");
  } else {
    lines = [quote];
  }

  return `“${formatQuoteTitleLines(lines)}”`;
}

export default function Problem() {
  const pathname = usePathname();
  const wrapperRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLElement>(null);
  const innerRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const kickerRef = useRef<HTMLParagraphElement>(null);
  const descRef = useRef<HTMLParagraphElement>(null);
  const previewWrapRef = useRef<HTMLDivElement>(null);
  const cardsContainerRef = useRef<HTMLDivElement>(null);
  const eyebrowRef = useRef<HTMLSpanElement>(null);

  const cardsRef = useRef<(HTMLDivElement | null)[]>([]);
  const previewsRef = useRef<(HTMLDivElement | null)[]>([]);

  useEffect(() => {
    // Force a scroll trigger refresh when mounting to resolve dynamic layout changes
    const timer = setTimeout(() => {
      ScrollTrigger.refresh();
    }, 100);

    const wrapper = wrapperRef.current;
    const section = sectionRef.current;
    const inner = innerRef.current;
    if (!wrapper || !section || !inner) return;

    // Filter null values from arrays
    const cards = cardsRef.current.filter((c): c is HTMLDivElement => c !== null);
    const previews = previewsRef.current.filter((p): p is HTMLDivElement => p !== null);
    const cardsContainer = cardsContainerRef.current;
    const previewWrap = previewWrapRef.current;

    if (cards.length === 0 || !cardsContainer || !previewWrap) return;

    let mm: gsap.MatchMedia | null = null;
    let isDisposed = false;
    let lastW = typeof window !== "undefined" ? window.innerWidth : 0;
    let lastH = typeof window !== "undefined" ? window.innerHeight : 0;

    const setupAnimation = () => {
      if (isDisposed) return;
      if (mm) {
        mm.revert();
      }
      mm = gsap.matchMedia();

      mm.add("(min-width: 1024px)", () => {
      // 1. Capture coordinates relative to the centered container (innerRect) to prevent horizontal centering offsets
      const startRects = cards.map((card) => card.getBoundingClientRect());
      const innerRect = inner.getBoundingClientRect();
      const descWrapRect = descRef.current?.parentElement?.getBoundingClientRect();

      const innerStyle = window.getComputedStyle(inner);
      const paddingLeft = parseFloat(innerStyle.paddingLeft) || 0;
      const paddingTop = parseFloat(innerStyle.paddingTop) || 0;

      // Calculate responsive card sizing
      const innerPadding = paddingLeft * 2;
      const availableWidth = innerRect.width - innerPadding;
      const cardWidth = Math.floor(availableWidth / 6);

      // Measure natural required height across all cards at cardWidth so descriptions are never trimmed
      let maxContentH = 0;
      cards.forEach((card) => {
        const clone = card.cloneNode(true) as HTMLDivElement;
        clone.style.position = "absolute";
        clone.style.visibility = "hidden";
        clone.style.width = `${cardWidth}px`;
        clone.style.height = "auto";
        clone.style.minHeight = "auto";
        clone.style.maxHeight = "none";
        document.body.appendChild(clone);
        const scrollH = clone.scrollHeight;
        document.body.removeChild(clone);
        if (scrollH > maxContentH) maxContentH = scrollH;
      });

      // Continuously adapt card height, bottom margin, and orbit depth to viewport height
      const minTargetH = Math.min(230, Math.max(185, Math.round(window.innerHeight * 0.228)));
      const targetCardHeight = Math.max(minTargetH, Math.ceil(maxContentH + 8));

      const bottomMargin = Math.round(Math.min(36, Math.max(8, innerRect.height * 0.03)));
      const finalY = Math.round(innerRect.height - targetCardHeight - bottomMargin);

      // Continuously size and position portrait preview between description bottom and card row top
      const descBottomLocal = descWrapRect ? Math.round(descWrapRect.bottom - innerRect.top) : 120;
      const spaceForPreview = Math.max(180, finalY - descBottomLocal);
      const minBottomGap = Math.round(Math.min(36, Math.max(16, spaceForPreview * 0.08)));
      const minTopGap = Math.round(Math.min(48, Math.max(16, spaceForPreview * 0.09)));
      const maxWidthByCol = Math.round(Math.max(180, (innerRect.width - innerPadding) * 0.22));
      const previewSize = Math.round(
        Math.min(380, maxWidthByCol, Math.max(160, spaceForPreview - minTopGap - minBottomGap))
      );
      const slack = Math.max(24, spaceForPreview - previewSize);
      const bottomGap = Math.min(minBottomGap, Math.round(slack * 0.45));
      const previewTop = Math.round(Math.max(descBottomLocal + 12, finalY - bottomGap - previewSize));

      gsap.set(previewWrap, {
        top: previewTop,
        width: previewSize,
        maxWidth: previewSize,
        height: previewSize,
      });

      const hRatio = Math.min(1, Math.max(0, (window.innerHeight - 720) / 200));
      const orbitRadius = Math.round(140 + 100 * hRatio);
      const dipScale = 0.35 + 0.45 * hRatio;

      // 2. Set cards to absolute positioning relative to their parent container (inner)
      cards.forEach((card, index) => {
        const isSecondRow = index >= 3;
        const initialY = isSecondRow
          ? innerRect.height + 50
          : startRects[index].top - innerRect.top - paddingTop;

        gsap.set(card, {
          position: "absolute",
          left: startRects[index].left - innerRect.left - paddingLeft,
          top: initialY,
          width: startRects[index].width,
          height: targetCardHeight,
          x: 0,
          y: 0,
          rotation: 0,
          rotationX: 0,
          rotationY: 0,
          force3D: false,
        });
      });

      // 3. Make cards container cover the whole layout so its coordinate context matches .problemInner
      // Reset any grid margins, paddings, or grid column constraints from the default stylesheet
      gsap.set(cardsContainer, {
        position: "absolute",
        left: 0,
        top: 0,
        width: "100%",
        height: "100%",
        display: "block",
        margin: 0,
        padding: 0,
        transform: "none",
        gridColumn: "1 / -1", // Clear grid column spans (like grid-column: 3 / 5)
        gridRow: "1 / -1",    // Clear grid row spans
        zIndex: 6,
      });

      // 4. Set previews initial states
      previews.forEach((p, idx) => {
        if (idx === 0) {
          gsap.set(p, { opacity: 1, rotation: 0 });
        } else {
          gsap.set(p, { opacity: 0, rotation: 60 });
        }
      });

      let currentStep = -1;
      let currentActiveIndex = 0;
      const animatePreviewSwitch = (nextIndex: number, nextStep: number) => {
        if (nextIndex === currentActiveIndex) return;

        // Kill any existing/running transitions on the preview images to prevent overlapping
        gsap.killTweensOf(previews);

        const direction = nextStep > currentStep ? 1 : -1;
        const outPreview = previews[currentActiveIndex];
        const inPreview = previews[nextIndex];

        // Position others
        previews.forEach((p, idx) => {
          if (idx !== currentActiveIndex && idx !== nextIndex) {
            gsap.set(p, { opacity: 0, rotation: direction * 60 });
          }
        });

        // Outgoing preview animation
        if (outPreview) {
          gsap.to(outPreview, {
            opacity: 0,
            rotation: -direction * 60,
            duration: 0.8,
            ease: "power2.out",
          });
        }

        // Incoming preview animation
        if (inPreview) {
          gsap.set(inPreview, {
            opacity: 0,
            rotation: direction * 60,
          });

          gsap.to(inPreview, {
            opacity: 1,
            rotation: 0,
            duration: 0.8,
            ease: "power2.out",
          });
        }

        currentActiveIndex = nextIndex;
        currentStep = nextStep;
      };

      // 5. Left and Right text updater with direct DOM manipulation for smooth performance
      const updateText = (
        eyebrowText: string,
        titleText: string,
        kickerText: string,
        descText: string,
        isQuote = false
      ) => {
        if (!eyebrowRef.current || !titleRef.current || !kickerRef.current || !descRef.current) return;
        const targets = [eyebrowRef.current, titleRef.current, kickerRef.current, descRef.current];

        gsap.killTweensOf(targets);

        gsap.to(targets, {
          opacity: 0,
          duration: 0.12,
          onComplete: () => {
            if (!eyebrowRef.current || !titleRef.current || !kickerRef.current || !descRef.current) return;

            eyebrowRef.current.innerHTML = `<i class="dot"></i>${eyebrowText}`;
            titleRef.current.innerHTML = titleText;
            titleRef.current.classList.toggle(styles.problemTitleQuote, isQuote);
            kickerRef.current.textContent = kickerText;
            descRef.current.textContent = descText;

            gsap.to(targets, { opacity: 1, duration: 0.18 });
          },
        });
      };

      // 6. Track active persona index across scroll progress
      let lastActiveIndex = -1;

      // Refresh measures this fold while Hero's pin spacer is reverted, so the
      // stored start is short by that pin and the fold locks on over Services.
      const gridWrap = wrapper.closest(".section-grid-wrap");
      const previousElement = gridWrap ? gridWrap.previousElementSibling : wrapper.previousElementSibling;
      const previousWrap = previousElement instanceof HTMLElement
        ? previousElement
        : null;

      const timeline = gsap.timeline({
        scrollTrigger: {
          trigger: wrapper,
          start: "top top",
          end: "+=5000",
          pin: true,
          pinSpacing: true,
          scrub: 1,
          anticipatePin: 0,
          invalidateOnRefresh: true,
          onRefresh: (self) => {
            const spacer = wrapper.parentElement?.classList.contains("pin-spacer")
              ? wrapper.parentElement
              : wrapper;
            const foldTop = spacer.getBoundingClientRect().top + window.scrollY;
            const servicesClear = previousWrap
              ? previousWrap.getBoundingClientRect().bottom + window.scrollY
              : foldTop;
            const start = Math.round(Math.max(foldTop, servicesClear));
            if (Math.abs(self.start - start) > 1) {
              (self as unknown as { setPositions: (s: number, e: number, r?: boolean) => void }).setPositions(start, start + 5000, true);
            }
          },
          onToggle: (self) => {
            gsap.set(gridWrap ?? wrapper, { zIndex: self.isActive ? 20 : "" });
          },
        },
        onUpdate: function () {
          const t = this.time();
          // Determine active index based on visual left-to-right order:
          // [Students (0), SMB Owners (3), Professionals (1), Creators (4), Founders (2), Enterprises (5)]
          const VISUAL_TO_ARRAY_INDEX = [0, 3, 1, 4, 2, 5];
          let activeIndex = -1;
          let step = -1;
          if (t >= 2.0) {
            step = Math.floor((t - 2.0) / 0.7);
            activeIndex = step > 5 ? VISUAL_TO_ARRAY_INDEX[5] : VISUAL_TO_ARRAY_INDEX[step];
          }

          if (activeIndex !== lastActiveIndex) {
            lastActiveIndex = activeIndex;

            // Update DOM active classes
            cards.forEach((c, idx) => {
              if (idx === activeIndex) {
                c.classList.add(styles.active);
              } else {
                c.classList.remove(styles.active);
              }
            });

            if (activeIndex === -1) {
              updateText(
                CONFIG.defaultText.eyebrow,
                CONFIG.defaultText.title,
                CONFIG.defaultText.kicker,
                CONFIG.defaultText.desc,
                false
              );
              animatePreviewSwitch(0, -1);
            } else {
              const cardData = CONFIG.cards[activeIndex];
              const formattedTitle = formatQuote(cardData.quote);
              const cleanLabel = cardData.label.toUpperCase().replace("FOR ", "");
              const formattedEyebrow = `${cleanLabel}`;

              updateText(
                formattedEyebrow,
                formattedTitle,
                CONFIG.defaultText.kicker,
                cardData.desc,
                true
              );
              animatePreviewSwitch(activeIndex, step);
            }
          }
        }
      });

      // ORBIT PHASE (combining curves, rotation, and width/height resizing)
      cards.forEach((card, index) => {
        // Interleave first and second rows in the final row to prevent diagonal crossing and extra Z rotation
        const targetIndex = index < 3 ? index * 2 : (index - 3) * 2 + 1;
        const finalX = targetIndex * cardWidth;
        const startX = startRects[index].left - innerRect.left - paddingLeft;
        const isSecondRow = index >= 3;
        const startY = isSecondRow
          ? innerRect.height + 50 + paddingTop
          : startRects[index].top - innerRect.top;

        // Calculate card's maximum tilt angle in the Z axis based on its position in the layout
        const maxRot = (targetIndex - 2.5) * 8; // outer cards tilt up to 20 degrees, inner cards tilt less

        timeline.to(
          card,
          {
            duration: 2,
            width: cardWidth,
            height: targetCardHeight,
            onUpdate: function () {
              const p = this.progress();
              const angle = Math.PI - Math.PI * p;
              const curveX = Math.cos(angle) * orbitRadius;
              const curveY = Math.sin(angle) * orbitRadius;

              // Rotate on scroll over a short scroll range (first 70% of the orbit phase)
              let rotation = 0;
              const rotRange = 0.7;
              if (p < rotRange) {
                rotation = maxRot * Math.sin((p / rotRange) * Math.PI);
              }

              gsap.set(card, {
                x: (finalX - startX) * p + curveX * 0.7 * Math.sin(Math.PI * p),
                // Plus sign (+ curveY) dips cards DOWNWARD in an arc to settle at the bottom row
                // Multiplying by Math.sin(Math.PI * p) starts and ends the vertical curve with 0 slope, preventing jumps
                y: (finalY - startY) * p + curveY * dipScale * Math.sin(Math.PI * p),
                rotation: rotation,
                rotationX: 0,
                rotationY: 0,
                force3D: true, // Force GPU layer to ensure completely smooth translation
              });
            },
          },
          0
        );
      });

      // Image wrapper opacity transition
      timeline.to(previewWrap, {
        opacity: 1,
        duration: 0.5,
      }, 1.5);

      // CARD SELECTION / PIN ACTIVATION SPACERS (Callbacks handled by timeline.onUpdate)
      cards.forEach((card) => {
        // Reserve scroll duration/space for this card's active storytelling state
        timeline.to(card, {
          duration: 0.7,
        });
      });
    });
    };

    setupAnimation();

    // Re-measure card text height & layout if web fonts finish loading after initial mount
    if (typeof document !== "undefined" && document.fonts && document.fonts.status !== "loaded") {
      document.fonts.ready.then(() => {
        if (!isDisposed) {
          setupAnimation();
          ScrollTrigger.refresh();
        }
      });
    }

    const handleResize = () => {
      if (window.innerWidth !== lastW || window.innerHeight !== lastH) {
        lastW = window.innerWidth;
        lastH = window.innerHeight;
        setupAnimation();
      }
    };
    window.addEventListener("resize", handleResize);

    return () => {
      isDisposed = true;
      clearTimeout(timer);
      window.removeEventListener("resize", handleResize);
      // Revert only this section's matchMedia / ScrollTriggers — never kill Hero's.
      if (mm) mm.revert();
    };
  }, [pathname]);

  return (
    <>
      <HeroLines collapseOnRetract />
      <div
        ref={wrapperRef}
        className={`${styles.problemWrapper} lightfold`}
        data-nav-surface="light"
      >
        <div
          className="section-grid-lines"
          aria-hidden="true"
          style={{ "--section-grid-line-color": "#FFFFFF" } as CSSProperties}
        >
          <span></span><span></span><span></span><span></span><span></span>
        </div>
        <section ref={sectionRef} className={styles.problem}>
          <div ref={innerRef} className={`container ${styles.problemInner}`}>

            {/* Original problemHead DOM tree structure completely restored */}
            <div className={styles.problemHead}>
              <span ref={eyebrowRef} className="eyebrow eyebrow--dark">
                <i className="dot"></i>{CONFIG.defaultText.eyebrow}
              </span>
              <h2
                ref={titleRef}
                className={styles.problemTitle}
                dangerouslySetInnerHTML={{ __html: CONFIG.defaultText.title }}
              />
              <p ref={kickerRef} className={styles.problemKicker}>
                {CONFIG.defaultText.kicker}
              </p>
              <div className={styles.problemDescWrap}>
                <p ref={descRef} className={styles.problemDesc}>
                  {CONFIG.defaultText.desc}
                </p>
              </div>
            </div>

            <span className={styles.problemRule} aria-hidden="true"></span>

            {/* Previews (only shown on desktop/animations) */}
            <div ref={previewWrapRef} className={styles.previewWrap}>
              {CONFIG.cards.map((card, idx) => (
                <div
                  key={idx}
                  ref={(el) => { previewsRef.current[idx] = el; }}
                  className={`${styles.preview} ${idx === 0 ? styles.active : ""}`}
                >
                  <img
                    className={styles.previewImage}
                    src={card.image}
                    alt={card.label}
                  />
                </div>
              ))}
            </div>

            {/* Stat Cards */}
            <div ref={cardsContainerRef} className={styles.statCards}>
              {CONFIG.cards.map((card, idx) => (
                <div
                  key={idx}
                  ref={(el) => { cardsRef.current[idx] = el; }}
                  className={styles.scardMini}
                >
                  <span className={styles.scardMiniLabel}>
                    <img src="/assets/box.svg" alt="" className="mark" aria-hidden="true" />
                    {card.label}
                  </span>
                  <p className={styles.scardMiniQuote}>
                    {card.quote.replace(/\|/g, "").replace(/<br\s*\/?>/g, " ").replace(/\s+/g, " ").trim()}
                  </p>
                  <div className={styles.scardMiniRule}></div>
                  <p className={styles.scardMiniDesc}>{card.desc}</p>
                  <p className={styles.scardMiniTitle}>{card.title || card.label}</p>
                </div>
              ))}
            </div>

          </div>
        </section>
      </div>
    </>
  );

}
