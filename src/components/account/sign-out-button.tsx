import { LogOut } from "lucide-react";
import { SignOutForm } from "@/components/auth/sign-out-form";
import { Button } from "@/components/ui/button";

/** Sign-out button for the account pages (see `SignOutForm` for what signing out does). */
export function SignOutButton({ className }: { className?: string }) {
  return (
    <SignOutForm className={className}>
      <Button type="submit" variant="outline" fullWidth><LogOut className="h-4 w-4" /> Sign out</Button>
    </SignOutForm>
  );
}
