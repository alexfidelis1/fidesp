package br.com.fidesp.data.local

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

@Dao
interface TransactionDao {
    @Query(
        """
        SELECT * FROM transactions
        WHERE workspaceId = :workspaceId AND deletedAtUtc IS NULL
        ORDER BY cicloPagamento ASC, dataVencimento ASC
        """
    )
    fun observeByWorkspace(workspaceId: String): Flow<List<TransactionEntity>>

    @Query("SELECT * FROM transactions WHERE syncStatus = 'PENDING' ORDER BY updatedAtUtc ASC")
    suspend fun getPendingSync(): List<TransactionEntity>

    @Query("SELECT COUNT(*) FROM transactions WHERE syncStatus = 'PENDING'")
    fun observePendingCount(): Flow<Int>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsert(item: TransactionEntity)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<TransactionEntity>)

    @Query("UPDATE transactions SET syncStatus = 'SYNCED' WHERE id = :id")
    suspend fun markSynced(id: String)

    @Query("UPDATE transactions SET deletedAtUtc = :deletedAt, updatedAtUtc = :deletedAt, syncStatus = 'PENDING' WHERE id = :id")
    suspend fun softDelete(id: String, deletedAt: String)
}

@Dao
interface CatalogDao {
    @Query("SELECT * FROM members WHERE workspaceId = :wsId ORDER BY displayName ASC")
    fun observeMembers(wsId: String): Flow<List<MemberEntity>>

    @Query("SELECT * FROM categories WHERE workspaceId = :wsId ORDER BY nome ASC")
    fun observeCategories(wsId: String): Flow<List<CategoryEntity>>

    @Query("SELECT * FROM accounts WHERE workspaceId = :wsId ORDER BY nome ASC")
    fun observeAccounts(wsId: String): Flow<List<AccountEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveMembers(items: List<MemberEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveCategories(items: List<CategoryEntity>)

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun saveAccounts(items: List<AccountEntity>)
}

@Database(
    entities = [
        TransactionEntity::class,
        MemberEntity::class,
        CategoryEntity::class,
        AccountEntity::class
    ],
    version = 1,
    exportSchema = false
)
abstract class FidespDatabase : RoomDatabase() {
    abstract fun transactionDao(): TransactionDao
    abstract fun catalogDao(): CatalogDao
}
