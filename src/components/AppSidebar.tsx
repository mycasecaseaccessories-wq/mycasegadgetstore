import { useState } from "react";
import { Link, useRouterState, useNavigate } from "@tanstack/react-router";
import {
  LayoutDashboard,
  Package,
  Calculator,
  ShoppingCart,
  Users,
  BarChart3,
  Settings,
  LogOut,
  Sparkles,
  Receipt,
  TrendingUp,
  PieChart,
  FileDown,
  FileUp,
  StickyNote,
  Boxes,
  Layers,
  Wallet,
  Truck,
  ClipboardList,
  Shield,
  Store,
  Activity,
  DatabaseBackup,
  CreditCard,
  PackageCheck,
  ChevronDown,
  Warehouse,
} from "lucide-react";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { useQuery } from "@tanstack/react-query";
import { signOut, useAuth } from "@/lib/auth";
import { useI18n } from "@/lib/i18n";
import { StorageImage } from "@/components/StorageImage";
import { useRoles } from "@/lib/roles";
import { supabase } from "@/integrations/supabase/client";

type NavItem = {
  title: string;
  url: string;
  icon: typeof LayoutDashboard;
  admin?: boolean;
  staff?: boolean;
};

type NavGroup = {
  id: string;
  title: string;
  icon: typeof LayoutDashboard;
  items: NavItem[];
};

export function AppSidebar() {
  const path = useRouterState({ select: (r) => r.location.pathname });
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useI18n();
  const { isAdmin, isStaff, loading: rolesLoading } = useRoles();
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});

  const { data: settings } = useQuery({
    queryKey: ["settings"],
    queryFn: async () => {
      const { data } = await supabase.from("settings").select("*").limit(1).maybeSingle();
      return data;
    },
  });

  const canSee = (item: NavItem) =>
    !item.admin || isAdmin || (item.staff && isStaff) || rolesLoading;

  const groups: NavGroup[] = [
    {
      id: "catalog",
      title: "Catalog & Pricing",
      icon: Package,
      items: [
        { title: t("nav.rates"), url: "/rates", icon: TrendingUp },
        { title: t("nav.products"), url: "/products", icon: Package },
        { title: t("nav.bulkVariants"), url: "/bulk-variants", icon: Layers },
        { title: t("nav.calculator"), url: "/calculator", icon: Calculator },
      ],
    },
    {
      id: "sales",
      title: "Sales & Orders",
      icon: ShoppingCart,
      items: [
        { title: t("nav.orders"), url: "/orders", icon: ShoppingCart },
        { title: "Preorder Management", url: "/preorders", icon: PackageCheck, admin: true, staff: true },
        { title: "Manual Sales", url: "/sales", icon: Receipt },
        { title: t("nav.vouchers"), url: "/vouchers", icon: Receipt, admin: true },
        { title: t("nav.customers"), url: "/customers", icon: Users },
      ],
    },
    {
      id: "delivery",
      title: "Delivery Management",
      icon: Truck,
      items: [
        { title: "Delivery Dashboard", url: "/delivery", icon: LayoutDashboard, admin: true, staff: true },
        { title: "Returns & POD", url: "/delivery-returns", icon: PackageCheck, admin: true, staff: true },
        { title: "Delivery Finance & COD", url: "/delivery-finance", icon: Wallet, admin: true, staff: true },
        { title: "Royal Express Reconciliation", url: "/delivery-remittances", icon: Wallet, admin: true, staff: true },
        { title: "Courier Statement Import", url: "/delivery-statement-import", icon: FileUp, admin: true, staff: true },
        { title: "Branches & Warehouses", url: "/delivery-branches", icon: Warehouse, admin: true, staff: true },
        { title: "Delivery Reports", url: "/delivery-reports", icon: BarChart3, admin: true, staff: true },
        { title: "Automation Settings", url: "/delivery-automation", icon: Activity, admin: true },
      ],
    },
    {
      id: "inventory",
      title: "Inventory & Procurement",
      icon: Warehouse,
      items: [
        { title: t("nav.inventory"), url: "/inventory", icon: Boxes },
        { title: t("nav.suppliers"), url: "/suppliers", icon: Truck },
        { title: t("nav.po"), url: "/purchase-orders", icon: ClipboardList },
      ],
    },
    {
      id: "finance",
      title: "Finance & Accounting",
      icon: Wallet,
      items: [
        { title: "Ledger", url: "/ledger", icon: ClipboardList },
        { title: "Payment Methods", url: "/payment-methods", icon: CreditCard, admin: true },
        { title: t("nav.expenses"), url: "/expenses", icon: Wallet, admin: true },
      ],
    },
    {
      id: "reports",
      title: "Reports & Analytics",
      icon: BarChart3,
      items: [
        { title: t("nav.reports"), url: "/reports", icon: BarChart3, admin: true },
        { title: t("nav.analytics"), url: "/analytics", icon: PieChart, admin: true },
        { title: t("nav.exports"), url: "/exports", icon: FileDown, admin: true },
        { title: "Import Records", url: "/imports", icon: FileUp, admin: true },
      ],
    },
    {
      id: "storefront",
      title: "Storefront & Content",
      icon: Store,
      items: [
        { title: t("nav.storefront"), url: "/shop", icon: Store },
        { title: t("nav.content"), url: "/content", icon: StickyNote },
      ],
    },
    {
      id: "system",
      title: "System Management",
      icon: Settings,
      items: [
        { title: t("nav.team"), url: "/team", icon: Shield, admin: true },
        { title: t("nav.activity"), url: "/activity", icon: Activity, admin: true },
        { title: t("nav.backup"), url: "/backup", icon: DatabaseBackup, admin: true },
        { title: "RLS Test", url: "/rls-test", icon: Shield, admin: true },
        { title: t("nav.settings"), url: "/settings", icon: Settings, admin: true },
      ],
    },
  ];

  const dashboardItem: NavItem = {
    title: t("nav.dashboard"),
    url: "/dashboard",
    icon: LayoutDashboard,
  };

  const visibleGroups = groups
    .map((group) => ({ ...group, items: group.items.filter(canSee) }))
    .filter((group) => group.items.length > 0);

  const isActive = (url: string) => path === url || path.startsWith(url + "/");
  const handleLogout = async () => {
    await signOut();
    navigate({ to: "/login" });
  };

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center gap-2 px-2 py-3">
          <StorageImage
            src={settings?.logo_url}
            alt=""
            className="h-9 w-9 rounded-lg object-cover shadow-sm"
            fallback={
              <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-primary to-accent text-primary-foreground shadow-sm">
                <Sparkles className="h-4 w-4" />
              </div>
            }
          />
          <div className="flex flex-col leading-tight group-data-[collapsible=icon]:hidden">
            <span className="text-sm font-semibold">{settings?.business_name || "My Case"}</span>
            <span className="text-xs text-muted-foreground">Admin Console</span>
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton asChild isActive={isActive(dashboardItem.url)} tooltip={dashboardItem.title}>
                  <Link to={dashboardItem.url}>
                    <dashboardItem.icon className="h-4 w-4" />
                    <span>{dashboardItem.title}</span>
                  </Link>
                </SidebarMenuButton>
              </SidebarMenuItem>

              {visibleGroups.map((group) => {
                const active = group.items.some((item) => isActive(item.url));
                const open = openGroups[group.id] ?? active;
                return (
                  <Collapsible
                    key={group.id}
                    open={open}
                    onOpenChange={(nextOpen) =>
                      setOpenGroups((current) => ({ ...current, [group.id]: nextOpen }))
                    }
                    className="group/collapsible"
                  >
                    <SidebarMenuItem>
                      <CollapsibleTrigger asChild>
                        <SidebarMenuButton isActive={active} tooltip={group.title}>
                          <group.icon className="h-4 w-4" />
                          <span>{group.title}</span>
                          <ChevronDown className="ml-auto h-4 w-4 transition-transform group-data-[state=open]/collapsible:rotate-180" />
                        </SidebarMenuButton>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <SidebarMenuSub>
                          {group.items.map((item) => {
                            const itemActive = isActive(item.url);
                            return (
                              <SidebarMenuSubItem key={item.url + item.title}>
                                <SidebarMenuSubButton asChild isActive={itemActive}>
                                  <Link to={item.url}>
                                    <item.icon className="h-4 w-4" />
                                    <span>{item.title}</span>
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                            );
                          })}
                        </SidebarMenuSub>
                      </CollapsibleContent>
                    </SidebarMenuItem>
                  </Collapsible>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter>
        <div className="flex items-center gap-2 px-2 py-2 group-data-[collapsible=icon]:hidden">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-semibold">
            {user?.email?.[0]?.toUpperCase() ?? "A"}
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-xs font-medium">{user?.email}</span>
            <span className="text-[10px] text-muted-foreground">Administrator</span>
          </div>
        </div>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton onClick={handleLogout} tooltip={t("common.signOut")}>
              <LogOut className="h-4 w-4" />
              <span>{t("common.signOut")}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  );
}
