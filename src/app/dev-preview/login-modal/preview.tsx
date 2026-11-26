"use client";
import { LoginModal } from "@/components/auth/login-modal";

/** `step="otp"` opens the code step with a sample number; nothing is sent from either step unless Continue is pressed. */
export function LoginModalPreview({ step }: { step?: "otp" }) {
  return <LoginModal open onClose={() => {}} onVerified={() => {}} eta="30–35 minutes" title="Login to place your order" previewStep={step} defaultMobile={step ? "9000000000" : undefined} />;
}
