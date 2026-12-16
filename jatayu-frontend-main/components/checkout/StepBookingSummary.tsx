import { MOCK_SEEKER_EMAIL, type ConsultationType } from "@/lib/booking";
import type { AvailableDiscountOption } from "@/lib/discountsApi";
import type { Expert } from "@/lib/experts";
import type { PaymentMethodId, PaymentDetailsState } from "./checkoutTypes";
import StepHeader from "./StepHeader";
import styles from "./StepBookingSummary.module.css";

export type StepBookingSummaryProps = {
  expert: Expert;
  consultationType: ConsultationType | null;
  durationMinutes?: number | null;
  scheduleLabel: string;
  paymentMethod: PaymentMethodId | null;
  paymentDetails?: PaymentDetailsState;
  subject: string;
  context: string;
  registerFirstName: string;
  registerLastName: string;
  registerEmail: string;
  registerPhone: string;
  onRegisterPhoneChange: (phone: string) => void;
  invoiceId: string;
  breakdown: {
    consultationFee: number;
    platformFee: number;
    gst: number;
    walletApplied: number;
    total: number;
  };
  availableDiscounts?: AvailableDiscountOption[];
  selectedDiscountId?: string | null;
  onSelectDiscount?: (discountId: string | null) => void;
  couponCodeInput?: string;
  onCouponCodeInputChange?: (value: string) => void;
  onApplyCoupon?: () => void;
  discountNotice?: string | null;
  onConfirmBooking?: () => void;
};

export default function StepBookingSummary({
  expert,
  consultationType,
  scheduleLabel,
  paymentMethod,
  paymentDetails,
  subject,
  context,
  registerFirstName,
  registerLastName,
  registerEmail,
  registerPhone,
  onRegisterPhoneChange,
  invoiceId,
  breakdown,
  availableDiscounts = [],
  selectedDiscountId = null,
  onSelectDiscount,
  couponCodeInput = "",
  onCouponCodeInputChange,
  onApplyCoupon,
  discountNotice = null,
}: StepBookingSummaryProps) {
  const fullName = [registerFirstName, registerLastName].filter(Boolean).join(" ") || "Priya Sharma";
  const userEmail = registerEmail || MOCK_SEEKER_EMAIL;

  return (
    <div className={styles.stepContent}>
      <StepHeader
        title="Booking Summary"
        subtitle="Please review your session and payment details before completing your booking."
      />
      <div className={styles.bookingBox}>
        <div className={styles.bookingBody}>
          {/* Section 2: Your Query */}
          <div className={styles.summarySection}>
            <div className={styles.sectionHeaderLine}>
              <span className={styles.sectionHeaderTitle}>Your Query</span>
              <span className={styles.sectionLine} aria-hidden="true" />
            </div>

            <div className={styles.sessionGrid}>
              <div className={`${styles.sessionInset} ${styles.sessionInsetFull}`}>
                <span className={styles.sessionLabel}>Subject / Topic</span>
                <span className={styles.sessionValue}>{subject || "General Consultation"}</span>
              </div>

              <div className={`${styles.sessionInset} ${styles.sessionInsetFull}`}>
                <span className={styles.sessionLabel}>Describe your challenges and questions</span>
                <p className={styles.contextText}>{context || "No additional context provided."}</p>
              </div>
            </div>
          </div>

          {/* Section 3: Account Details */}
          <div className={styles.summarySection}>
            <div className={styles.sectionHeaderLine}>
              <span className={styles.sectionHeaderTitle}>Account Details</span>
              <span className={styles.sectionLine} aria-hidden="true" />
            </div>

            <div className={styles.sessionGrid}>
              <div className={styles.sessionInset}>
                <span className={styles.sessionLabel}>Full Name</span>
                <span className={styles.sessionValue}>{fullName}</span>
              </div>

              <div className={styles.sessionInset}>
                <span className={styles.sessionLabel}>Email Address</span>
                <span className={styles.sessionValue}>{userEmail}</span>
              </div>

              <div className={styles.sessionInset}>
                <span className={styles.sessionLabel}>Phone Number</span>
                <input
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel-national"
                  aria-label="Phone Number"
                  className={styles.phoneField}
                  value={registerPhone}
                  onChange={(event) => onRegisterPhoneChange(event.target.value)}
                  placeholder="10-digit number"
                  maxLength={12}
                />
              </div>
            </div>
          </div>

          {/* Section 4: Discount & Promo Selection (Single-Discount Rule) */}
          {(availableDiscounts.length > 0 || onApplyCoupon) && (
            <div className={styles.summarySection}>
              <div className={styles.sectionHeaderLine}>
                <span className={styles.sectionHeaderTitle}>Available Offers (Select One)</span>
                <span className={styles.sectionLine} aria-hidden="true" />
              </div>

              {discountNotice && (
                <p
                  role="alert"
                  style={{
                    color: "#B91C1C",
                    background: "#FEF2F2",
                    border: "1px solid #FECACA",
                    borderRadius: 8,
                    padding: "8px 12px",
                    fontSize: 13,
                    marginBottom: 12,
                  }}
                >
                  {discountNotice}
                </p>
              )}

              {onApplyCoupon && (
                <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
                  <input
                    type="text"
                    aria-label="Promo code"
                    placeholder="Enter promo code"
                    value={couponCodeInput}
                    onChange={(e) => onCouponCodeInputChange?.(e.target.value.toUpperCase())}
                    className={styles.phoneField}
                    style={{ flex: "1 1 180px", textTransform: "uppercase" }}
                  />
                  <button
                    type="button"
                    onClick={onApplyCoupon}
                    style={{
                      padding: "8px 14px",
                      borderRadius: 8,
                      border: "1px solid #E53B17",
                      background: "#FFFFFF",
                      color: "#E53B17",
                      fontWeight: 600,
                      fontSize: 13,
                      cursor: "pointer",
                    }}
                  >
                    Apply Code
                  </button>
                </div>
              )}

              {availableDiscounts.length > 0 && onSelectDiscount && (
                <div style={{ display: "grid", gap: 8 }}>
                  <label
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                      padding: "10px 12px",
                      borderRadius: 8,
                      border: selectedDiscountId === null ? "1.5px solid #E53B17" : "1px solid #E2E8F0",
                      background: selectedDiscountId === null ? "rgba(229, 59, 23, 0.05)" : "#FFFFFF",
                      cursor: "pointer",
                    }}
                  >
                    <input
                      type="radio"
                      name="checkout-discount-selection"
                      checked={selectedDiscountId === null}
                      onChange={() => onSelectDiscount(null)}
                    />
                    <span style={{ fontSize: 13, fontWeight: 500 }}>No discount</span>
                  </label>

                  {availableDiscounts.map((offer) => {
                    const checked = selectedDiscountId === offer.id;
                    const savingsRupees = Math.round(offer.discountAmountPaise / 100);
                    return (
                      <label
                        key={offer.id}
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 10,
                          padding: "10px 12px",
                          borderRadius: 8,
                          border: checked ? "1.5px solid #E53B17" : "1px solid #E2E8F0",
                          background: checked ? "rgba(229, 59, 23, 0.05)" : "#FFFFFF",
                          cursor: "pointer",
                        }}
                      >
                        <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <input
                            type="radio"
                            name="checkout-discount-selection"
                            checked={checked}
                            onChange={() => onSelectDiscount(offer.id)}
                          />
                          <span>
                            <span style={{ display: "block", fontSize: 13, fontWeight: 600 }}>
                              {offer.name} ({offer.label})
                            </span>
                            <span style={{ display: "block", fontSize: 12, color: "#5E5E5E" }}>
                              {offer.source === "expert" ? "Expert Offer" : "Quipus Platform Offer"}
                              {offer.code ? ` • Code: ${offer.code}` : ""}
                            </span>
                          </span>
                        </span>
                        <span style={{ fontSize: 13, fontWeight: 600, color: "#15803D", whiteSpace: "nowrap" }}>
                          Save ₹{savingsRupees.toLocaleString("en-IN")}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
