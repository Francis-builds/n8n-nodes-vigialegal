import type {
	IDataObject,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IPollFunctions,
} from 'n8n-workflow';
import { NodeConnectionTypes } from 'n8n-workflow';
import { authenticationProperty } from '../VigiaLegal/descriptions';
import { SUPPLIER_STATUS_OPTIONS, TRAFFIC_LIGHT_OPTIONS } from '../VigiaLegal/options';
import type { PollFilters, PollState } from './polling';
import { latestSupplier, pollSuppliers } from './polling';

export class VigiaLegalTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Vigía Legal Trigger',
		name: 'vigiaLegalTrigger',
		icon: { light: 'file:vigialegal.svg', dark: 'file:vigialegal.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["event"]}}',
		description: 'Starts a workflow when a supplier changes in Vigía Legal',
		defaults: {
			name: 'Vigía Legal Trigger',
		},
		polling: true,
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'vigiaLegalApi',
				required: true,
				displayOptions: { show: { authentication: ['apiKey'] } },
			},
			{
				name: 'vigiaLegalOAuth2Api',
				required: true,
				displayOptions: { show: { authentication: ['oAuth2'] } },
			},
		],
		properties: [
			authenticationProperty,
			{
				displayName: 'Event',
				name: 'event',
				type: 'options',
				noDataExpression: true,
				options: [
					{
						name: 'Supplier Changed',
						value: 'supplierChanged',
						description:
							'A supplier record, its traffic light or one of its documents changed since the last poll',
					},
				],
				default: 'supplierChanged',
			},
			{
				displayName: 'Filters',
				name: 'filters',
				type: 'collection',
				placeholder: 'Add Filter',
				default: {},
				options: [
					{
						displayName: 'Status',
						name: 'estado',
						type: 'options',
						options: SUPPLIER_STATUS_OPTIONS,
						default: 'active',
						description: 'Only suppliers in this status',
					},
					{
						displayName: 'Traffic Light',
						name: 'semaforo',
						type: 'options',
						options: TRAFFIC_LIGHT_OPTIONS,
						default: 'red',
						description: 'Only suppliers whose latest traffic light has this color',
					},
				],
			},
		],
	};

	async poll(this: IPollFunctions): Promise<INodeExecutionData[][] | null> {
		const filters = this.getNodeParameter('filters', {}) as PollFilters;

		if (this.getMode() === 'manual') {
			const latest = await latestSupplier(this, filters);
			return latest.length > 0 ? [this.helpers.returnJsonArray(latest as IDataObject[])] : null;
		}

		const state = this.getWorkflowStaticData('node') as PollState;
		const rows = await pollSuppliers(this, state, filters);
		return rows.length > 0 ? [this.helpers.returnJsonArray(rows as IDataObject[])] : null;
	}
}
