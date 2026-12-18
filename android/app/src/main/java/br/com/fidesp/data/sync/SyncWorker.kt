package br.com.fidesp.data.sync

import android.content.Context
import androidx.hilt.work.HiltWorker
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import br.com.fidesp.data.local.TransactionDao
import br.com.fidesp.data.remote.FidespApi
import br.com.fidesp.data.remote.SyncBatchRequest
import br.com.fidesp.data.remote.SyncMutationDto
import dagger.assisted.Assisted
import dagger.assisted.AssistedInject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import java.util.concurrent.TimeUnit

/**
 * Worker Offline-First do Fidesp Android:
 * 1. Verifica se o servidor local está online (GET /api/health).
 * 2. Se estiver offline, solicita Result.retry() com backoff exponencial sem perder nada do Room.
 * 3. Assim que detectar o servidor de pé, envia todos os registros PENDING com idempotência
 *    (mutation_id) e resolução Last-Write-Wins (updatedAtUtc + soft delete deletedAtUtc).
 */
@HiltWorker
class SyncWorker @AssistedInject constructor(
    @Assisted appContext: Context,
    @Assisted params: WorkerParameters,
    private val transactionDao: TransactionDao,
    private val api: FidespApi
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result {
        val prefs = applicationContext.getSharedPreferences("fidesp_prefs", Context.MODE_PRIVATE)
        val token = prefs.getString("jwt_token", null) ?: return Result.success()

        // 1. Detecta se o servidor local Fidesp está de pé
        val serverAlive = try {
            api.health().isSuccessful
        } catch (_: Exception) {
            false
        }
        if (!serverAlive) {
            return Result.retry()
        }

        // 2. Busca pendências gravadas localmente no Room
        val pending = transactionDao.getPendingSync()
        if (pending.isEmpty()) return Result.success()

        val mutations = pending.map { tx ->
            SyncMutationDto(
                mutation_id = tx.mutationId,
                entity_type = if (tx.deletedAtUtc != null) "transaction_delete" else "transaction",
                workspace_id = tx.workspaceId,
                client_updated_at = tx.updatedAtUtc,
                payload = buildJsonObject {
                    put("id", tx.id)
                    put("account_id", tx.accountId)
                    tx.categoryId?.let { put("category_id", it) }
                    put("paid_by_member_id", tx.paidByMemberId)
                    put("tipo", tx.tipo)
                    put("descricao", tx.descricao)
                    put("valor", tx.valor)
                    put("data_competencia", tx.dataCompetencia)
                    put("data_vencimento", tx.dataVencimento)
                    put("ciclo_pagamento", tx.cicloPagamento)
                    put("status", tx.status)
                    put("forma_pagamento", tx.formaPagamento)
                    tx.notes?.let { put("notes", it) }
                    tx.deletedAtUtc?.let { put("deleted_at", it) }
                }
            )
        }

        return try {
            val response = api.syncBatch("Bearer $token", SyncBatchRequest(mutations))
            val byMutationId = pending.associateBy { it.mutationId }
            response.results.forEach { res ->
                if (res.status == "applied" || res.status == "duplicate") {
                    byMutationId[res.mutation_id]?.let { tx ->
                        transactionDao.markSynced(tx.id)
                    }
                }
            }
            Result.success()
        } catch (_: Exception) {
            // Falha temporária de rede -> WorkManager reexecuta com backoff exponencial
            Result.retry()
        }
    }
}

object SyncScheduler {
    private const val UNIQUE_ONE_TIME = "fidesp_sync_now"
    private const val UNIQUE_PERIODIC = "fidesp_sync_periodic"

    fun enqueueImmediateSync(context: Context) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val req = OneTimeWorkRequestBuilder<SyncWorker>()
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
            .build()

        WorkManager.getInstance(context)
            .enqueueUniqueWork(UNIQUE_ONE_TIME, ExistingWorkPolicy.REPLACE, req)
    }

    fun schedulePeriodicSync(context: Context) {
        val constraints = Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build()

        val req = PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES)
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build()

        WorkManager.getInstance(context)
            .enqueueUniquePeriodicWork(UNIQUE_PERIODIC, ExistingPeriodicWorkPolicy.KEEP, req)
    }
}
