import type { ReactNode } from "react"
import { SidebarInset } from "@/components/ui/base-ui/sidebar"
import { AppSidebar } from "./app-sidebar"
import { NarrowTopBar } from "./narrow-top-bar"

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <>
      <AppSidebar />
      <SidebarInset className="min-w-0">
        <NarrowTopBar />
        {children}
      </SidebarInset>
    </>
  )
}
