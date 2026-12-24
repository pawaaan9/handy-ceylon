import { CalendarClock, FileText, Zap } from "lucide-react";

import { IconTile } from "@/components/app-shell/dashboard-kit";

import type { BookingMode } from "../types";

const tiles = {
  urgent: { icon: Zap, tone: "urgent" },
  quote_visit: { icon: CalendarClock, tone: "sand" },
  quote_online: { icon: FileText, tone: "primary" },
} as const;

/** The coloured square that stands for how a job was asked for. */
export const ModeTile = ({ mode, className }: { mode: BookingMode; className?: string }) => <IconTile {...tiles[mode]} className={className} />;
