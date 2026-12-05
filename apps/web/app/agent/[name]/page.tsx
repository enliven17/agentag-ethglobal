import { AgentReport } from '@/components/AgentReport'

export default async function AgentPage({ params }: { params: Promise<{ name: string }> }) {
  const { name } = await params
  return <AgentReport name={decodeURIComponent(name)} />
}
