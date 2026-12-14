import { getRelationshipService } from "@/modules/relationship/application/relationship-service";
import { getMediaPerformanceService } from "@/modules/marketing/application/media-performance-service";
import { getMetaAdsService } from "@/modules/integrations/application/meta-ads-service";
import { createDefaultAutomationActionRegistry } from "@/modules/automations/application/predefined-entry-automation-actions";
import { getAutomationEngineService } from "@/modules/automations/application/automation-engine-service";
import { createLifecycleAutomationScanner } from "@/modules/automations/application/lifecycle-automation-scheduler";
import { createAutomationWorkerService } from "@/modules/automations/application/automation-worker-service";
import { createWorkerBatchRunner } from "@/modules/automations/application/worker-batch-runner";
import { createWhatsAppWebhookWorkerService } from "@/modules/integrations/application/whatsapp-webhook-worker-service";
import { createEmailMessageWorkerService } from "@/modules/integrations/application/email-message-worker-service";
import { localEmailSinkTransport } from "@/modules/integrations/application/email-transport";
import { createTelephonyWorkerService } from "@/modules/integrations/application/telephony-worker-service";
import { localTelephonySimulator } from "@/modules/integrations/application/telephony-transport";
import { createCalendarWorkerService } from "@/modules/integrations/application/calendar-worker-service";
import { localCalendarSandbox } from "@/modules/integrations/application/calendar-transport";
import { createGoogleCalendarWorkerService } from "@/modules/integrations/application/google-calendar-worker-service";
import { createGoogleCalendarKeyRotationWorker } from "@/modules/integrations/application/google-calendar-key-rotation";
import { getConversionFeedbackService } from "@/modules/conversion-feedback/application/conversion-feedback-service";
import { getMetaNativeFeedbackWorker } from "@/modules/acquisition-api/application/meta-native-feedback-worker";
import { createCloserCompensationWorker } from "@/modules/finance/application/closer-compensation-worker";
import { getPaymentWorkerService } from "@/modules/payments/application/payment-worker-service";
import { createMeetingParticipantEmailWorker } from "@/modules/meetings/application/meeting-participant-email-service";
import { createTelegramLeadAlertWorker } from "@/modules/integrations/application/telegram-lead-alert-service";
import { createTopSendVoiceWorker } from "@/modules/integrations/application/topsend-voice-service";
import { createMarketingFormPartialLeadWorker } from "@/modules/marketing-forms/application/marketing-form-partial-lead-service";
import { getLeadIntakeService } from "@/modules/leads/application/lead-intake-service";
import { getMetaNativeService } from "@/modules/acquisition-api/application/meta-native-service";
import { getLeadAdAttributionService } from "@/modules/marketing/application/lead-ad-attribution-service";
import { getGrowthPlanService } from "@/modules/growth-plan/application/growth-plan-service";
import { getFathomService } from "@/modules/fathom/application/fathom-service";
import { getRoadmapService } from "@/modules/roadmap/application/roadmap-service";
import type { ApplicationConfig } from "@/shared/core/config/application-config";
import { getDatabaseClient } from "@/shared/core/database/client";

export function createDefaultWorkerBatchRunner(config: ApplicationConfig) {
  const database = getDatabaseClient();
  const automationEngine = getAutomationEngineService();
  const common = {
    database,
    now: () => new Date(),
    lockTimeoutSeconds: config.AUTOMATION_LOCK_TIMEOUT_SECONDS,
    backoffBaseSeconds: config.AUTOMATION_BACKOFF_BASE_SECONDS,
  };
  const automationWorker = createAutomationWorkerService({
    ...common,
    actionExecutor: createDefaultAutomationActionRegistry(),
  });
  const lifecycleScanner = createLifecycleAutomationScanner({
    database,
    publish: automationEngine.publish,
    now: common.now,
  });
  const paymentWorker = getPaymentWorkerService();
  const compensationWorker = createCloserCompensationWorker(common);
  const calendarWorker = createCalendarWorkerService({ ...common, adapter: localCalendarSandbox });
  const googleCalendarWorker = createGoogleCalendarWorkerService(common);
  const googleCalendarKeyRotationWorker = createGoogleCalendarKeyRotationWorker({ database, now: common.now });
  const telephonyWorker = createTelephonyWorkerService({ ...common, adapter: localTelephonySimulator });
  const emailWorker = createEmailMessageWorkerService({ ...common, transport: localEmailSinkTransport });
  const whatsappWorker = createWhatsAppWebhookWorkerService(common);
  const metaConversionWorker = getConversionFeedbackService();
  const meetingParticipantEmailWorker = createMeetingParticipantEmailWorker(common);
  const telegramLeadAlertWorker = createTelegramLeadAlertWorker(common);
  const topSendVoiceWorker = createTopSendVoiceWorker(common);
  const partialLeadWorker = createMarketingFormPartialLeadWorker({ ...common, leadIntake: getLeadIntakeService() });

  return Object.freeze({
    database,
    runner: createWorkerBatchRunner({
      scanDue: lifecycleScanner.scanDue,
      // Active prospecting is paused: the CRM only works ad-sourced leads, and its
      // reconciliation scans dominated per-tick database load.
      processors: [
        // Availability-critical Meta jobs must run before the one-job serverless batch is exhausted.
        { key: "meta-native-lead-poll", processNext: getMetaNativeService().pollRecentLeads },
        { key: "meta-ads", processNext: getMetaAdsService().processDue },
        { key: "lead-ad-attribution", processNext: getLeadAdAttributionService().processNext },
        { key: "meta-conversions", processNext: metaConversionWorker.processNext },
        { key: "google-calendar-key-rotation", processNext: googleCalendarKeyRotationWorker.processNext },
        { key: "topsend-voice", processNext: topSendVoiceWorker.processNext },
        { key: "telegram-lead-alert", processNext: telegramLeadAlertWorker.processNext },
        { key: "marketing-form-partial-lead", processNext: partialLeadWorker.processNext },
        { key: "meta-native-intake-recovery", processNext: getMetaNativeService().recoverNext },
        { key: "payments", processNext: paymentWorker.processNext },
        { key: "closer-compensation", processNext: compensationWorker.processNext },
        { key: "calendar", processNext: calendarWorker.processNext },
        { key: "google-calendar", processNext: googleCalendarWorker.processNext },
        { key: "meeting-participant-email", processNext: meetingParticipantEmailWorker.processNext },
        { key: "telephony", processNext: telephonyWorker.processNext },
        { key: "email", processNext: emailWorker.processNext },
        { key: "whatsapp", processNext: whatsappWorker.processNext },
        { key: "automations", processNext: automationWorker.processNext },
        { key: "meta-native-feedback", processNext: getMetaNativeFeedbackWorker().processNext },
        { key: "marketing-audit", processNext: getMediaPerformanceService().processDailyReconciliation },
        // Snapshot automático do forecast no 1º dia útil de cada mês (idempotente por plano e mês).
        { key: "growth-forecast-snapshot", processNext: getGrowthPlanService().processMonthlySnapshot },
        // Fathom: reconcilia calls gravadas (rede de segurança do webhook) a cada hora e aplica a retenção.
        { key: "fathom-sync", processNext: getFathomService().processNext },
        // Foto automática do roadmap no 1º dia útil de cada mês (idempotente: roadmapId:auto:AAAA-MM).
        { key: "roadmap-snapshot", processNext: getRoadmapService().processMonthlySnapshot },
        // Relacionamento Clientes: venda ganha vira cliente, recorrências, atrasos, saúde, relatório de sexta e resumo diário.
        { key: "relationship", processNext: getRelationshipService().processNext },
      ],
    }),
  });
}
