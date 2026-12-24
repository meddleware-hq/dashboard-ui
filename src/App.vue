<script setup lang="ts">
// The dashboard shell: header, sidebar (a drawer on a phone), the routed tool, footer. The shell hosts the one shared wallet connection and
// the network choice; every tool view renders inline from its own package and reads them from the @meddleware/wallet-adapter singleton.
// Vue, the dashboard's router, the shared components and composables of @meddleware/ui, the helpers of @meddleware/web-utils, the shared wallet and network state of @meddleware/wallet-adapter, and this app's own modules.
import { computed } from 'vue'
import {
  AppFooter,
  AppHeader,
  AppSidebar,
  BrandMark,
  ColorModeControl,
  CopyableAddress,
  CopyrightLine,
  TradingDisclosure,
  ExplorerLink,
  SidebarGroup,
  SidebarItem,
  StatusWidget,
  UiAppShell,
  UiButton,
  UiStatusDot,
  useColorMode,
} from '@meddleware/ui'
import { safePath, suiExplorerUrl } from '@meddleware/web-utils'
import { useNetwork, useWallet } from '@meddleware/wallet-adapter'
import { TOOLS, toolById } from './tools.js'
import NetworkSelector from './components/NetworkSelector.vue'
import { keepToOpenNetwork } from './network.js'
import { useRoute, useRouter } from './router/index.js'

// The colour mode (dark by default) and whether the visitor asked to remember it on this device.
const { mode, remember } = useColorMode('dark')
// The current route and the router (links follow in place through `follow`), and the shared network choice (kept on a network the dashboard offers).
const route = useRoute()
const router = useRouter()
const { network, explorerNetwork } = useNetwork()
keepToOpenNetwork()

// The menu: the tools (each opens in the tool console), then what is about Meddleware itself (copy review 2, approved 2026-11-20).
// The id of the open tool, when the route is a tool page.
const currentTool = computed(() => (route.value.name === 'tool' ? route.value.params.tool : undefined))

// The dashboard hosts the single shared wallet connection for every inline tool view. It requests the superset of features the tools need so
// the connect control only offers wallets capable of every operation; individual tools still feature-guard at call time.
// The wallet state.
const { account, disconnect } = useWallet({ requiredFeatures: ['sui:signTransaction', 'sui:signPersonalMessage'] })

// Where the footer links to: the user documentation and the developer documentation; a build can point them elsewhere.
const DOCS_URL = import.meta.env.VITE_DOCS_URL || 'https://docs.meddleware.co.uk/'
const DEV_URL = import.meta.env.VITE_DEV_URL || 'https://meddleware.dev/'

// SuiVision has no localnet explorer, so the address links to it only on a public network; on localnet it is copy-only.
// Whether the connected address can link to an explorer (a local network has none).
const hasExplorer = computed(() => network.value !== 'localnet')
// The page's one heading (visually hidden): the open tool's name, or the route's title.
const title = computed(() => toolById(currentTool.value)?.name ?? route.value.title ?? 'Meddleware')
</script>

<template>
  <UiAppShell>
    <!-- Header: the brand link and the colour-mode control. -->
    <template #header>
      <AppHeader variant="dark" sidebar-id="main-nav" menu-label="Open the menu">
        <template #brand>
          <a :href="safePath(router.href('/'))" class="brand-link" @click="router.follow($event, '/')"><BrandMark class="mark" /> Meddleware</a>
        </template>
        <template #actions>
          <ColorModeControl v-model="mode" v-model:remember="remember" />
        </template>
      </AppHeader>
    </template>

    <!-- Sidebar: the tools, then what is about Meddleware itself, the network selector once a wallet is connected, and the wallet at the foot. -->
    <template #sidebar>
      <!-- The navigation landmark, labelled "Dashboard"; a drawer on a phone. -->
      <AppSidebar id="main-nav" variant="dark" nav-label="Dashboard">
        <!-- The tools: "All tools", then one item per tool. -->
        <SidebarGroup label="Tools" :level="1">
          <SidebarItem label="All tools" icon="▦" :href="router.href('/')" :active="route.name === 'tools'" @click="router.follow($event, '/')" />
          <SidebarItem
            v-for="t in TOOLS"
            :key="t.id"
            :label="t.name"
            :icon="t.icon"
            :href="router.href(`/tools/${t.id}`)"
            :active="currentTool === t.id"
            @click="router.follow($event, `/tools/${t.id}`)"
          />
        </SidebarGroup>
        <!-- The treasury, and two links out: the standards page and the public roadmap. -->
        <SidebarGroup label="About Meddleware" :level="1">
          <SidebarItem label="Treasury" icon="🏦" :href="router.href('/treasury')" :active="route.name === 'treasury'" @click="router.follow($event, '/treasury')" />
          <SidebarItem label="Standards we use ↗" icon="📐" href="https://meddleware.dev/platform/standards" />
          <SidebarItem label="Roadmap ↗" icon="🗺" href="https://roadmap.meddleware.co.uk" />
        </SidebarGroup>

        <!-- The network selector appears once a wallet is connected. -->
        <template #body>
          <NetworkSelector v-if="account" />
        </template>

        <!-- The foot: the connected address with its explorer link and a disconnect button, or a plain note that no wallet is connected. -->
        <template #foot>
          <p v-if="account" class="foot">
            <CopyableAddress :address="account.address">
              <ExplorerLink v-if="hasExplorer" :href="suiExplorerUrl('account', account.address, explorerNetwork)" :value="account.address" />
            </CopyableAddress>
            <UiButton variant="link" size="sm" @click="disconnect">Disconnect</UiButton>
          </p>
          <p v-else class="foot"><UiStatusDot status="unknown" size="sm" /> No wallet connected. Only tools that need one will ask.</p>
        </template>
      </AppSidebar>
    </template>

    <!-- The page heading is visually hidden because each screen draws its own visible headings. -->
    <h1 class="mw-visually-hidden">{{ title }}</h1>
    <!-- The routed screen (nothing for an unknown address, as before). -->
    <component :is="route.component" v-if="route.component" />

    <!-- Footer: the copyright line (the Kopimi notice), the platform status and a link to the treasury. -->
    <template #footer>
      <!-- The footer links to the docs and the developer site. -->
      <AppFooter variant="dark" :docs-url="DOCS_URL" :dev-url="DEV_URL">
        <template #start>
          <!-- The shared copyright notice: the Kopimi symbol, the year, the organisation and the statement. -->
          <CopyrightLine symbol-variant="kopimi" rights-statement="jam" />
          <!-- Who runs the site, as company law asks: Meddleware Ltd's registered particulars and a contact address (design-tokens notice.json). -->
          <TradingDisclosure />
        </template>
        <!-- The platform status, read from the public status service. -->
        <StatusWidget />
        <template #end>
          <!-- Meddleware's own funds, in public: in the footer as on the landing page. -->
          <a :href="safePath(router.href('/treasury'))" @click="router.follow($event, '/treasury')">Treasury</a>
        </template>
      </AppFooter>
    </template>
  </UiAppShell>
</template>

<style scoped>
/* The brand link is plain text with the mark beside it. */
.brand-link {
  display: flex;
  align-items: center;
  gap: var(--space-2xs);
  color: inherit;
  text-decoration: none;
}
/* The mark takes the accent colour. */
.mark {
  color: var(--accent);
}
/* The sidebar foot: the wallet address and its disconnect button, wrapping on a narrow sidebar. */
.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2xs);
  margin: 0;
  padding: var(--space-xs) var(--space-sm);
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: var(--font-size-sm);
}
</style>
