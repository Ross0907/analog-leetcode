import { SiteHeader } from '../components/site-header';
import { WorkspaceSettings } from './workspace-settings';
import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Workspace settings', robots: { index: false, follow: false } };

export default function SettingsPage() { return <><SiteHeader/><WorkspaceSettings/></>; }
