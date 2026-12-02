"use client";

import { LogOut } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useToast } from "@/components/providers/toast-provider";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { signOutEverywhere } from "@/lib/session-api";

// For a lost laptop or a browser left open somewhere: ends every sign-in of this account on the server, this one too
export function SignOutEverywhere() {
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);

  async function signOut() {
    const result = await signOutEverywhere();
    if (!result.ok) {
      toast({ title: "Could not sign you out everywhere", description: result.message, tone: "error" });
      return;
    }
    router.replace("/login");
  }

  return (
    <Card>
      <CardHeader title="Sign-ins" description="A sign-in lasts while you use the panel. Sign out everywhere if a device was lost or a browser was left open." />
      <CardContent>
        <div className="flex justify-end">
          <Button variant="outline" leftIcon={<LogOut className="h-4 w-4" />} onClick={() => setOpen(true)}>
            Sign out of all devices
          </Button>
        </div>
      </CardContent>
      <ConfirmDialog
        open={open}
        onClose={() => setOpen(false)}
        onConfirm={() => void signOut()}
        title="Sign out of all devices?"
        description="Every sign-in of your account ends at once, in every browser, this one too. You will sign in again with your password."
        confirmLabel="Sign out everywhere"
      />
    </Card>
  );
}
