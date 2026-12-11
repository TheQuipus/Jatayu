import ExpertProfileEditor from "@/components/expert/profile/ExpertProfileEditor";
import Typography from "@/components/ui/Typography";
import styles from "./ExpertProfilePage.module.css";

export default function ExpertProfilePage() {
  return (
    <section className={styles.page}>
      <div className={`container ${styles.pageInner}`}>
        <header className={styles.pageHeader}>
          <div className={styles.headerTop}>
            <Typography as="h1" variant="pageTitle" className={styles.pageTitle}>
              Your <span className={styles.accentWord}>Profile</span>
            </Typography>
          </div>
          <Typography as="p" variant="pageSubtitle" className={styles.pageSubtitle}>
            Review and update your expert profile, consultation preferences, and availability schedule.
          </Typography>
        </header>

        <ExpertProfileEditor />
      </div>
    </section>
  );
}
