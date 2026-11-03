"use client";
import { useTheme } from "next-themes";
import { Toaster as Sonner, type ToasterProps } from "sonner";

function Toaster(props: ToasterProps) {
  const { resolvedTheme } = useTheme();
  return (
    <Sonner
      theme={(resolvedTheme as ToasterProps["theme"]) ?? "light"}
      position="bottom-right"
      toastOptions={{ classNames: { toast: "!rounded-2xl !border-border !bg-popover !text-popover-foreground" } }}
      {...props}
    />
  );
}
export { Toaster };
