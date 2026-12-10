import Typography from "@/components/ui/Typography";
import styles from "./ExpertAvailabilityPage.module.css";

export default function AvailabilityHeader() {
  return (
    <header className={styles.pageHeader}>
      <div className={styles.pageHeaderText}>
        <div className={styles.eyebrow}>
          <span className={styles.livePulseDot} />
          <span>Expert Schedule Matrix // Availability</span>
        </div>
        <Typography as="h1" variant="pageTitle" className={styles.pageTitle}>
          Availability &amp; <span className={styles.accentWord}>Calendar</span>
        </Typography>
        <Typography as="p" variant="pageSubtitle" className={styles.pageSubtitle}>
          Configure your weekly working hours, manage date exceptions, and set custom booking parameters.
        </Typography>
      </div>
      <div className={styles.titleRule} aria-hidden="true" />
    </header>
  );
}
