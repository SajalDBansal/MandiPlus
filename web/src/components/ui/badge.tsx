import * as React from "react";
import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva("inline-flex w-fit shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold [&>svg]:size-3", {
  variants: {
    variant: {
      default: "bg-muted text-foreground/80",
      brand: "bg-accent text-accent-foreground",
      ink: "bg-ink text-ink-foreground",
      success: "bg-success-soft text-success",
      danger: "bg-destructive-soft text-destructive",
      warning: "bg-warning-soft text-warning",
      outline: "border border-border text-foreground/80",
      solid: "bg-primary text-primary-foreground",
    },
  },
  defaultVariants: { variant: "default" },
});

function Badge({ className, variant, asChild = false, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants> & { asChild?: boolean }) {
  const Comp = asChild ? Slot.Root : "span";
  return <Comp data-slot="badge" className={cn(badgeVariants({ variant }), className)} {...props} />;
}
export { Badge, badgeVariants };
