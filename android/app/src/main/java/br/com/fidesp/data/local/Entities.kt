package br.com.fidesp.data.local

import androidx.room.Entity
import androidx.room.PrimaryKey

object SyncStatus {
    const val PENDING = "PENDING"
    const val SYNCED = "SYNCED"
    const val FAILED = "FAILED"
}

@Entity(tableName = "transactions")
data class TransactionEntity(
    @PrimaryKey val id: String,
    val workspaceId: String,
    val accountId: String,
    val categoryId: String?,
    val paidByMemberId: String,
    val tipo: String,              // RECEITA | DESPESA | TRANSFERENCIA
    val descricao: String,
    val valor: Double,
    val dataCompetencia: String,   // yyyy-MM-dd
    val dataVencimento: String,    // yyyy-MM-dd
    val cicloPagamento: String,    // DIA_01 | DIA_15
    val status: String,            // PAGO | PENDENTE | ATRASADO
    val formaPagamento: String,    // PIX | CARTAO_CREDITO | ...
    val notes: String? = null,
    val splitsJson: String? = null,
    val updatedAtUtc: String,      // ISO-8601 UTC para resolução Last-Write-Wins
    val deletedAtUtc: String? = null,
    val syncStatus: String = SyncStatus.PENDING,
    val mutationId: String
)

@Entity(tableName = "members")
data class MemberEntity(
    @PrimaryKey val id: String,
    val workspaceId: String,
    val displayName: String,
    val role: String
)

@Entity(tableName = "categories")
data class CategoryEntity(
    @PrimaryKey val id: String,
    val workspaceId: String,
    val nome: String,
    val tipo: String,
    val cor: String
)

@Entity(tableName = "accounts")
data class AccountEntity(
    @PrimaryKey val id: String,
    val workspaceId: String,
    val nome: String
)
