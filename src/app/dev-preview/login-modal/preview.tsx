"use client";
import { LoginModal } from "@/components/auth/login-modal";

export function LoginModalPreview() {
  return <LoginModal open onClose={() => {}} onVerified={() => {}} eta="30–35 minutes" title="Login to place your order" />;
}
