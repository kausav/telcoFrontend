import { api, LONG_TIMEOUT_MS } from './client';
import type { ErDataRequest, ErDataResponse, ErGenerateRequest, ErGenerateResponse, ErModel, ErSampleRequest, ErSampleResponse, ErStylesResponse, ErValidateResponse } from './types';

/** The LLM drafts an ER model from catalog scenarios, from CSV / JSON / SQL files, or from both. It can take a minute, so the long timeout applies. */
export const generateErModel = async (body: ErGenerateRequest, signal?: AbortSignal): Promise<ErGenerateResponse> =>
  (await api.post<ErGenerateResponse>('/er/generate', body, { timeout: LONG_TIMEOUT_MS, signal })).data;

/** Checks a model a person has edited (no LLM). The server's rules are the only rules: the UI does not repeat them. */
export const validateErModel = async (model: ErModel, signal?: AbortSignal): Promise<ErValidateResponse> =>
  (await api.post<ErValidateResponse>('/er/validate', model, { signal })).data;

/** Rows for every entity of a model, foreign keys pointing at real parent rows. With `useLlm` it can take a while, so the long timeout applies. */
export const generateErData = async (body: ErDataRequest, signal?: AbortSignal): Promise<ErDataResponse> =>
  (await api.post<ErDataResponse>('/er/generate-data', body, { timeout: LONG_TIMEOUT_MS, signal })).data;

/** Sample CSV, JSON or SQL for a scenario or journey of the catalog. The LLM designs the tables, so the long timeout applies. */
export const generateErSample = async (body: ErSampleRequest, signal?: AbortSignal): Promise<ErSampleResponse> =>
  (await api.post<ErSampleResponse>('/er/sample', body, { timeout: LONG_TIMEOUT_MS, signal })).data;

/** The modelling styles and which of them can be used now (only the entity-relationship style today). */
export const getErStyles = async (signal?: AbortSignal): Promise<ErStylesResponse> =>
  (await api.get<ErStylesResponse>('/er/styles', { signal })).data;
