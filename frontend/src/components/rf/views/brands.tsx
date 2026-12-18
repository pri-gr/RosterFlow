'use client'

import { useState } from 'react'
import { PageHeader, Tabs } from '../primitives'
import { useStore } from '@/lib/store'
import { BrandsTab } from '../org/brands-tab'
import { PodsTab } from '../org/pods-tab'
import { TeamsTab } from '../org/teams-tab'

type Tab = 'teams' | 'pods' | 'brands'

/** Organisation management: teams → pods, brands → processes. Everything is read from and saved to MySQL via the API. */
export function BrandsView() {
  const { teams, pods, brands, processes } = useStore()
  const [tab, setTab] = useState<Tab>('brands')
  return (
    <div className="flex flex-col">
      <PageHeader title="Organisation" description="Manage teams and pods, and the brands and processes they work on.">
        <Tabs
          tabs={[
            { value: 'teams', label: 'Teams', count: teams.length },
            { value: 'pods', label: 'Pods', count: pods.length },
            { value: 'brands', label: 'Brands & processes', count: brands.length + processes.length },
          ]}
          value={tab}
          onChange={setTab}
        />
      </PageHeader>
      {tab === 'teams' && <TeamsTab />}
      {tab === 'pods' && <PodsTab />}
      {tab === 'brands' && <BrandsTab />}
    </div>
  )
}
