import type { INodePropertyOptions } from 'n8n-workflow';

export const SUPPLIER_STATUS_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Active', value: 'active' },
	{ name: 'Blocked', value: 'blocked' },
	{ name: 'Compliant', value: 'compliant' },
	{ name: 'Compliant With Findings', value: 'compliant_with_findings' },
	{ name: 'Deactivated', value: 'deactivated' },
	{ name: 'Draft', value: 'draft' },
	{ name: 'Inactive', value: 'inactive' },
	{ name: 'Non-Compliant', value: 'non_compliant' },
	{ name: 'Onboarding', value: 'onboarding' },
	{ name: 'Pending Information', value: 'pending_information' },
	{ name: 'Suspended', value: 'suspended' },
	{ name: 'Under Review', value: 'under_review' },
];

export const TRAFFIC_LIGHT_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Green', value: 'green' },
	{ name: 'Yellow', value: 'yellow' },
	{ name: 'Red', value: 'red' },
];

export const DOCUMENT_STATUS_OPTIONS: INodePropertyOptions[] = [
	{ name: 'Expired', value: 'expired' },
	{ name: 'Invalid', value: 'invalid' },
	{ name: 'Needs Review', value: 'needs_review' },
	{ name: 'Pending', value: 'pending' },
	{ name: 'Processing', value: 'processing' },
	{ name: 'Superseded', value: 'superseded' },
	{ name: 'Valid', value: 'valid' },
];
