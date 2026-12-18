package br.com.fidesp.ui

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.CloudDone
import androidx.compose.material.icons.filled.CloudOff
import androidx.compose.material.icons.filled.Dashboard
import androidx.compose.material.icons.filled.ReceiptLong
import androidx.compose.material.icons.filled.Settings
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import br.com.fidesp.data.local.TransactionEntity
import br.com.fidesp.data.repository.FinanceRepository
import br.com.fidesp.data.sync.SyncScheduler
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import java.text.NumberFormat
import java.util.Locale
import javax.inject.Inject

private val EmeraldPrimary = Color(0xFF059669)
private val IndigoDia01 = Color(0xFF4F46E5)
private val AmberDia15 = Color(0xFFD97706)

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    @Inject
    lateinit var repository: FinanceRepository

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(primary = EmeraldPrimary)
            ) {
                FidespRootApp(repository = repository, onForceSync = {
                    SyncScheduler.enqueueImmediateSync(this)
                })
            }
        }
    }
}

private fun formatBrl(value: Double): String =
    NumberFormat.getCurrencyInstance(Locale("pt", "BR")).format(value)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun FidespRootApp(
    repository: FinanceRepository,
    onForceSync: () -> Unit
) {
    val scope = rememberCoroutineScope()
    var tab by remember { mutableStateOf(0) }
    var showQuickAdd by remember { mutableStateOf(false) }
    var cycleFilter by remember { mutableStateOf("TODOS") }

    // Workspace padrão local enquanto sincronizado com a sessão autenticada
    val workspaceId = "local-default-workspace"
    val transactions by repository.observeTransactions(workspaceId).collectAsState(initial = emptyList())
    val pendingCount by repository.observePendingCount().collectAsState(initial = 0)

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Column {
                        Text("Fidesp", fontWeight = FontWeight.ExtraBold)
                        Text(
                            if (pendingCount == 0) "Sincronizado" else "Offline ($pendingCount pendências)",
                            style = MaterialTheme.typography.labelSmall,
                            color = if (pendingCount == 0) EmeraldPrimary else AmberDia15
                        )
                    }
                },
                actions = {
                    IconButton(onClick = onForceSync) {
                        Icon(
                            imageVector = if (pendingCount == 0) Icons.Default.CloudDone else Icons.Default.CloudOff,
                            contentDescription = "Status de sincronização",
                            tint = if (pendingCount == 0) EmeraldPrimary else AmberDia15
                        )
                    }
                }
            )
        },
        floatingActionButton = {
            FloatingActionButton(
                onClick = { showQuickAdd = true },
                containerColor = EmeraldPrimary,
                contentColor = Color.White
            ) {
                Icon(Icons.Default.Add, contentDescription = "Lançamento rápido em 3 toques")
            }
        },
        bottomBar = {
            NavigationBar {
                NavigationBarItem(
                    selected = tab == 0,
                    onClick = { tab = 0 },
                    icon = { Icon(Icons.Default.Dashboard, null) },
                    label = { Text("Resumo") }
                )
                NavigationBarItem(
                    selected = tab == 1,
                    onClick = { tab = 1 },
                    icon = { Icon(Icons.Default.ReceiptLong, null) },
                    label = { Text("Extrato") }
                )
                NavigationBarItem(
                    selected = tab == 2,
                    onClick = { tab = 2 },
                    icon = { Icon(Icons.Default.Settings, null) },
                    label = { Text("Sync") }
                )
            }
        }
    ) { padding ->
        Box(modifier = Modifier.padding(padding).fillMaxSize()) {
            when (tab) {
                0 -> DashboardTab(transactions)
                1 -> StatementTab(
                    transactions = transactions,
                    cycleFilter = cycleFilter,
                    onCycleChange = { cycleFilter = it }
                )
                2 -> SyncSettingsTab(pendingCount = pendingCount, onForceSync = onForceSync)
            }
        }
    }

    if (showQuickAdd) {
        QuickEntryDialog(
            onDismiss = { showQuickAdd = false },
            onSave = { descricao, valor, tipo, ciclo ->
                scope.launch {
                    repository.saveQuickTransaction(
                        workspaceId = workspaceId,
                        accountId = "default-account",
                        categoryId = null,
                        paidByMemberId = "default-member",
                        tipo = tipo,
                        descricao = descricao,
                        valor = valor,
                        cicloPagamento = ciclo
                    )
                    showQuickAdd = false
                }
            }
        )
    }
}

@Composable
private fun DashboardTab(transactions: List<TransactionEntity>) {
    val desp01 = transactions.filter { it.tipo == "DESPESA" && it.cicloPagamento == "DIA_01" }.sumOf { it.valor }
    val desp15 = transactions.filter { it.tipo == "DESPESA" && it.cicloPagamento == "DIA_15" }.sumOf { it.valor }
    val receitas = transactions.filter { it.tipo == "RECEITA" }.sumOf { it.valor }

    Column(
        modifier = Modifier.fillMaxSize().padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp)
    ) {
        Card(modifier = Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp)) {
                Text("Saldo do Mês", style = MaterialTheme.typography.labelMedium)
                Text(
                    formatBrl(receitas - (desp01 + desp15)),
                    style = MaterialTheme.typography.headlineMedium,
                    fontWeight = FontWeight.ExtraBold,
                    color = EmeraldPrimary
                )
            }
        }

        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            Card(
                modifier = Modifier.weight(1f),
                colors = CardDefaults.cardColors(containerColor = IndigoDia01.copy(alpha = 0.08f))
            ) {
                Column(Modifier.padding(14.dp)) {
                    Text("Despesas Dia 01", fontWeight = FontWeight.Bold, color = IndigoDia01)
                    Spacer(Modifier.height(4.dp))
                    Text(formatBrl(desp01), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                }
            }
            Card(
                modifier = Modifier.weight(1f),
                colors = CardDefaults.cardColors(containerColor = AmberDia15.copy(alpha = 0.10f))
            ) {
                Column(Modifier.padding(14.dp)) {
                    Text("Despesas Dia 15", fontWeight = FontWeight.Bold, color = AmberDia15)
                    Spacer(Modifier.height(4.dp))
                    Text(formatBrl(desp15), style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)
                }
            }
        }
    }
}

@Composable
private fun StatementTab(
    transactions: List<TransactionEntity>,
    cycleFilter: String,
    onCycleChange: (String) -> Unit
) {
    val filtered = remember(transactions, cycleFilter) {
        if (cycleFilter == "TODOS") transactions
        else transactions.filter { it.cicloPagamento == cycleFilter }
    }

    Column(Modifier.fillMaxSize().padding(16.dp)) {
        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            listOf("TODOS" to "Todos", "DIA_01" to "Dia 01", "DIA_15" to "Dia 15").forEach { (key, label) ->
                FilterChip(
                    selected = cycleFilter == key,
                    onClick = { onCycleChange(key) },
                    label = { Text(label) }
                )
            }
        }
        Spacer(Modifier.height(12.dp))
        LazyColumn(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            items(filtered, key = { it.id }) { tx ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(14.dp).fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text(tx.descricao, fontWeight = FontWeight.Bold)
                            Text(
                                "${if (tx.cicloPagamento == "DIA_01") "Dia 01" else "Dia 15"} • ${tx.dataVencimento}",
                                style = MaterialTheme.typography.labelSmall
                            )
                        }
                        Text(
                            formatBrl(tx.valor),
                            fontWeight = FontWeight.ExtraBold,
                            color = if (tx.tipo == "RECEITA") EmeraldPrimary else Color(0xFFE11D48)
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun SyncSettingsTab(pendingCount: Int, onForceSync: () -> Unit) {
    Column(Modifier.fillMaxSize().padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        Text("Sincronização Offline-First", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
        Text("Pendências na fila local (Room): $pendingCount")
        Text("Assim que o servidor local Fidesp for detectado, o WorkManager envia tudo automaticamente.")
        Button(onClick = onForceSync) {
            Text("Sincronizar Agora")
        }
    }
}

@Composable
private fun QuickEntryDialog(
    onDismiss: () -> Unit,
    onSave: (descricao: String, valor: Double, tipo: String, ciclo: String) -> Unit
) {
    var valorStr by remember { mutableStateOf("") }
    var descricao by remember { mutableStateOf("") }
    var tipo by remember { mutableStateOf("DESPESA") }
    var ciclo by remember { mutableStateOf("DIA_01") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Novo Lançamento Rápido") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = tipo == "DESPESA", onClick = { tipo = "DESPESA" }, label = { Text("Despesa") })
                    FilterChip(selected = tipo == "RECEITA", onClick = { tipo = "RECEITA" }, label = { Text("Receita") })
                }
                OutlinedTextField(
                    value = valorStr,
                    onValueChange = { valorStr = it },
                    label = { Text("Valor (R$)") },
                    singleLine = true
                )
                OutlinedTextField(
                    value = descricao,
                    onValueChange = { descricao = it },
                    label = { Text("Descrição") },
                    singleLine = true
                )
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(selected = ciclo == "DIA_01", onClick = { ciclo = "DIA_01" }, label = { Text("Ciclo Dia 01") })
                    FilterChip(selected = ciclo == "DIA_15", onClick = { ciclo = "DIA_15" }, label = { Text("Ciclo Dia 15") })
                }
            }
        },
        confirmButton = {
            Button(onClick = {
                val valor = valorStr.replace(",", ".").toDoubleOrNull() ?: 0.0
                if (valor > 0 && descricao.isNotBlank()) {
                    onSave(descricao, valor, tipo, ciclo)
                }
            }) { Text("Salvar") }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("Cancelar") }
        }
    )
}
