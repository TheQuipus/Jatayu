"use client";

import Link from "next/link";
import Image from "next/image";
import {
  Sparkles,
  Target,
  MessageSquare,
  Calendar,
  Shield,
  Zap,
  ArrowRight,
  Lock,
  ShieldCheck,
  Mail,
} from "lucide-react";
import RegisterLeftPanel from "@/components/seeker/onboarding/RegisterLeftPanel";
import register from "./register.shared.module.css";
import styles from "./WelcomeStep.module.css";

type WelcomeStepProps = {
  onStart: () => void;
};

export default function WelcomeStep({ onStart }: WelcomeStepProps) {
  return (
    <section className={register.registerCard}>
      <RegisterLeftPanel />

      <div className={`${register.registerRight} ${register.registerRightScroll}`}>
        {/* Main Header */}
        <h1 className={styles.mainTitle}>
          Find Your Perfect <br className={styles.mobileBreak} />
          <span className={styles.gradientText}>Expert Guide</span>
        </h1>
        <p className={styles.subtitle}>
          Answer a few questions and we'll match you with verified experts tailored exactly to your needs.
        </p>

        {/* Top Badges Row */}
        <div className={styles.badgesRow}>
          <div className={styles.topBadge}>
            <Shield size={12} className={styles.badgeIcon} />
            <span>10k+ Experts</span>
          </div>
          <div className={styles.topBadge}>
            <Target size={12} className={styles.badgeIcon} />
            <span>98% Match</span>
          </div>
          <div className={styles.topBadge}>
            <Zap size={12} className={styles.badgeIcon} />
            <span>2h Response</span>
          </div>
        </div>

        {/* What Happens Next Grid */}
        <div className={styles.whatNextSection} style={{ padding: "20px 16px", marginBottom: "28px" }}>
          <h2 className={styles.whatNextHeader}>
            What Happens Next
          </h2>
          
          <div className={styles.nextGrid} style={{ gap: "16px" }}>
            <div className={styles.gridCard}>
              <div className={styles.gridIconWrap} style={{ width: "32px", height: "32px" }}>
                <Sparkles size={14} className={styles.gridIcon} />
              </div>
              <div className={styles.gridText}>
                <h3>Tell us your needs</h3>
                <p>Answer brief questions about your goals.</p>
              </div>
            </div>

            <div className={styles.gridCard}>
              <div className={styles.gridIconWrap} style={{ width: "32px", height: "32px" }}>
                <Target size={14} className={styles.gridIcon} />
              </div>
              <div className={styles.gridText}>
                <h3>Match with experts</h3>
                <p>Our AI finds the top 3 matches.</p>
              </div>
            </div>

            <div className={styles.gridCard}>
              <div className={styles.gridIconWrap} style={{ width: "32px", height: "32px" }}>
                <MessageSquare size={14} className={styles.gridIcon} />
              </div>
              <div className={styles.gridText}>
                <h3>Choose your format</h3>
                <p>Call, video, or chat.</p>
              </div>
            </div>

            <div className={styles.gridCard}>
              <div className={styles.gridIconWrap} style={{ width: "32px", height: "32px" }}>
                <Calendar size={14} className={styles.gridIcon} />
              </div>
              <div className={styles.gridText}>
                <h3>Book your session</h3>
                <p>Instant scheduling.</p>
              </div>
            </div>
          </div>
        </div>

        {/* Testimonials Pills Row */}
        <div className={styles.testimonialsRow} style={{ justifyContent: "flex-start", gap: "8px", marginBottom: "20px" }}>
          <div className={styles.testimonialPill}>
            <div className={styles.avatarWrap} style={{ width: "24px", height: "24px" }}>
              <Image
                src="/assets/img/avatar1.png"
                alt="User"
                width={24}
                height={24}
                className={styles.avatarImg}
              />
            </div>
            <span>Ideal Business Coach matched</span>
          </div>

          <div className={styles.testimonialPill}>
            <div className={styles.avatarWrap} style={{ width: "24px", height: "24px" }}>
              <Image
                src="/assets/img/avatar2.png"
                alt="User"
                width={24}
                height={24}
                className={styles.avatarImg}
              />
            </div>
            <span>Saved my project</span>
          </div>
        </div>

        {/* Divider Line */}
        <hr className={styles.divider} style={{ margin: "16px 0 20px" }} />

        {/* Security & Checkpoint Row */}
        <div className={styles.trustItemsRow} style={{ justifyContent: "flex-start", gap: "16px", marginBottom: "24px" }}>
          <div className={styles.trustItem}>
            <Lock size={12} className={styles.trustIcon} />
            <span>SSL Encrypted</span>
          </div>
          <div className={styles.trustItem}>
            <ShieldCheck size={12} className={styles.trustIcon} />
            <span>100% Compliant</span>
          </div>
          <div className={styles.trustItem}>
            <Mail size={12} className={styles.trustIcon} />
            <span>No spam</span>
          </div>
        </div>

        {/* Action CTAs */}
        <div className={styles.actionsRow} style={{ justifyContent: "flex-start", margin: 0, gap: "12px" }}>
          <button
            type="button"
            className={styles.startBtn}
            onClick={onStart}
          >
            <span>Start My Journey</span>
            <ArrowRight size={14} />
          </button>
          
          <Link href="/expert/" className={styles.browseBtn}>
            Browse Experts
          </Link>
        </div>

        <p className={styles.joinNote}>
          Join over 50,000+ users who found their perfect guides.
        </p>

        {/* Bottom Tag Chips */}
        <div className={styles.tagsFooter} style={{ justifyContent: "flex-start", gap: "6px" }}>
          <span className={styles.tagChip} style={{ padding: "4px 10px", fontSize: "10px" }}>GROWTH</span>
          <span className={styles.tagChip} style={{ padding: "4px 10px", fontSize: "10px" }}>BUSINESS</span>
          <span className={styles.tagChip} style={{ padding: "4px 10px", fontSize: "10px" }}>LEGAL</span>
          <span className={styles.tagChip} style={{ padding: "4px 10px", fontSize: "10px" }}>FINANCE</span>
          <span className={styles.tagChip} style={{ padding: "4px 10px", fontSize: "10px" }}>DESIGN</span>
          <span className={styles.tagChip} style={{ padding: "4px 10px", fontSize: "10px" }}>TECH</span>
        </div>
      </div>
    </section>
  );
}
