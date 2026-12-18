package br.com.fidesp.data.repository

import android.content.Context
import br.com.fidesp.data.local.SyncStatus
import br.com.fidesp.data.local.TransactionDao
import br.com.fidesp.data.local.TransactionEntity
import br.com.fidesp.data.sync.SyncScheduler
import dagger.hilt.android.qualifiers.ApplicationContext
import kotlinx.coroutines.flow.Flow
import java.time.Instant
import java.time.LocalDate
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class FinanceRepository @Inject constructor(
    @ApplicationContext private val context: Context,
    private val transactionDao: TransactionDao
) {
    fun observeTransactions(workspaceId: String): Flow<List<TransactionEntity>> =
        transactionDao.observeByWorkspace(workspaceId)

    fun observePendingCount(): Flow<Int> =
        transactionDao.observePendingCount()

    /**
     * Estratégia Offline-First:
     * Salva imediatamente no Room com syncStatus = PENDING e dispara o SyncWorker.
     * Se o servidor local estiver desligado, os dados ficam 100% seguros no aparelho
     * e sobem automaticamente assim que o servidor voltar a responder.
     */
    suspend fun saveQuickTransaction(
        workspaceId: String,
        accountId: String,
        categoryId: String?,
        paidByMemberId: String,
        tipo: String,
        descricao: String,
        valor: Double,
        cicloPagamento: String,
        status: String = "PAGO",
        formaPagamento: String = "PIX"
    ) {
        val today = LocalDate.now().toString()
        val nowUtc = Instant.now().toString()
        val entity = TransactionEntity(
            id = UUID.randomUUID().toString(),
            workspaceId = workspaceId,
            accountId = accountId,
            categoryId = categoryId,
            paidByMemberId = paidByMemberId,
            tipo = tipo,
            descricao = descricao.trim(),
            valor = valor,
            dataCompetencia = today,
            dataVencimento = today,
            cicloPagamento = cicloPagamento,
            status = status,
            formaPagamento = formaPagamento,
            updatedAtUtc = nowUtc,
            syncStatus = SyncStatus.PENDING,
            mutationId = UUID.randomUUID().toString()
        )
        transactionDao.upsert(entity)
        SyncScheduler.enqueueImmediateSync(context)
    }

    suspend fun softDeleteTransaction(id: String) {
        transactionDao.softDelete(id, Instant.now().toString())
        SyncScheduler.enqueueImmediateSync(context)
    }
}
