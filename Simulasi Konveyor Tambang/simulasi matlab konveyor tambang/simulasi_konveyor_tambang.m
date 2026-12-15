clear;
clc;
close all;

c_biru = [0.05 0.22 0.60];
c_merah = [0.75 0.08 0.08];
c_oranye = [0.78 0.35 0.00];
c_hijau = [0.00 0.45 0.22];
c_ungu = [0.45 0.05 0.55];
c_abu = [0.15 0.15 0.15];

nama_preset = {'normal', 'avalanche', 'pulley_slip', 'overload'};
label_skenario = {'Normal Operation', 'Material Back-Slip', 'Pulley Lagging Slip', 'Heavy Bulk Overload'};
n_sken = numel(nama_preset);

hasil_sken = cell(n_sken, 1);
t_start_arr = zeros(n_sken, 1);
J_sys_arr = zeros(n_sken, 1);
Fg_arr = zeros(n_sken, 1);
Ff_arr = zeros(n_sken, 1);
Fin_arr = zeros(n_sken, 1);
Fe_peak_arr = zeros(n_sken, 1);
Fe_ss_arr = zeros(n_sken, 1);
taum_peak_arr = zeros(n_sken, 1);
taum_ss_arr = zeros(n_sken, 1);
P_peak_arr = zeros(n_sken, 1);
P_ss_arr = zeros(n_sken, 1);
SF_min_arr = zeros(n_sken, 1);
SF_ss_arr = zeros(n_sken, 1);
pslip_arr = false(n_sken, 1);
mslip_arr = false(n_sken, 1);

for i = 1:n_sken
    cfg = ambil_config(nama_preset{i});
    pk = hitung_kondisi(cfg, cfg.v_0, cfg.a_start, 0.0);
    ss = hitung_kondisi(cfg, cfg.v_0, 0.0, 0.0);
    tr_s = simulasi_transien_konveyor(cfg, 25.0, 0.05);
    hasil_sken{i} = struct('cfg', cfg, 'pk', pk, 'ss', ss, 'tr', tr_s);

    t_start_arr(i) = cfg.v_0 / cfg.a_start;
    J_sys_arr(i) = ss.J_sys;
    Fg_arr(i) = ss.F_g_kN;
    Ff_arr(i) = ss.F_f_idler_kN;
    Fin_arr(i) = pk.F_in_trans_kN;
    Fe_peak_arr(i) = pk.F_e_kN;
    Fe_ss_arr(i) = ss.F_e_kN;
    taum_peak_arr(i) = pk.tau_m;
    taum_ss_arr(i) = ss.tau_m;
    P_peak_arr(i) = pk.P_motor;
    P_ss_arr(i) = ss.P_motor;
    SF_min_arr(i) = pk.SF_slip;
    SF_ss_arr(i) = ss.SF_slip;
    pslip_arr(i) = pk.pulley_slipping;
    mslip_arr(i) = ss.material_slipping;
end

tabel_skenario = table( ...
    label_skenario(:), round(t_start_arr, 2), round(J_sys_arr, 2), ...
    round(Fg_arr, 3), round(Ff_arr, 3), round(Fin_arr, 3), ...
    round(Fe_peak_arr, 3), round(Fe_ss_arr, 3), ...
    round(taum_peak_arr, 2), round(taum_ss_arr, 2), ...
    round(P_peak_arr, 2), round(P_ss_arr, 2), ...
    round(SF_min_arr, 4), round(SF_ss_arr, 4), ...
    pslip_arr, mslip_arr, ...
    'VariableNames', {'Skenario', 't_start_s', 'J_sys_kgm2', ...
    'Fg_kN', 'Ff_kN', 'Fin_kN', 'Fe_peak_kN', 'Fe_ss_kN', ...
    'tau_peak_Nm', 'tau_ss_Nm', 'P_peak_kW', 'P_ss_kW', ...
    'SF_min', 'SF_ss', 'Pulley_Slip', 'Material_Slip'});
fprintf('1. RINGKASAN 4 SKENARIO UJI KONVEYOR 1-DOF (MATLAB)\n');
disp(tabel_skenario);

sc_labels = {'Q = 300 t/h (Ringan)'; 'Q = 600 t/h (Baseline)'; 'Q = 900 t/h (Berat)'; 'Idler Aus (f = 0.030)'};
sc_Q = [300.0; 600.0; 900.0; 600.0];
sc_f = [0.022; 0.022; 0.022; 0.030];
sc_J = zeros(4, 1);
sc_Ppk = zeros(4, 1);
sc_Pss = zeros(4, 1);
sc_SFmin = zeros(4, 1);
sc_SFss = zeros(4, 1);

for i = 1:4
    cfg_sc = ambil_config('normal');
    cfg_sc.Q = sc_Q(i);
    cfg_sc.f_idler = sc_f(i);
    pk_sc = hitung_kondisi(cfg_sc, cfg_sc.v_0, cfg_sc.a_start, 0.0);
    ss_sc = hitung_kondisi(cfg_sc, cfg_sc.v_0, 0.0, 0.0);
    sc_J(i) = ss_sc.J_sys;
    sc_Ppk(i) = pk_sc.P_motor;
    sc_Pss(i) = ss_sc.P_motor;
    sc_SFmin(i) = pk_sc.SF_slip;
    sc_SFss(i) = ss_sc.SF_slip;
end

tabel_study_cases = table( ...
    sc_labels, sc_Q, sc_f, round(sc_J, 2), ...
    round(sc_Ppk, 2), round(sc_Pss, 2), round(sc_SFmin, 4), round(sc_SFss, 4), ...
    'VariableNames', {'Study_Case', 'Q_th', 'f_idler', 'J_sys_kgm2', ...
    'P_peak_kW', 'P_ss_kW', 'SF_min', 'SF_ss'});
fprintf('2. VALIDASI STUDY CASES SENSITIVITAS (nasywan.tex)\n');
disp(tabel_study_cases);

csv_path = 'conveyor_telemetry.csv';
ada_csv = isfile(csv_path);
preset_transien = 'normal';
t_akhir = 25.0;
data_csv = [];
cfg_tr = ambil_config('normal');

if ada_csv
    raw_csv = readtable(csv_path, 'TextType', 'string');
    if height(raw_csv) >= 2 && raw_csv.t(end) > raw_csv.t(1)
        data_csv = raw_csv;
        p_csv = char(raw_csv.preset(1));
        preset_transien = p_csv;
        if ismember(p_csv, nama_preset)
            cfg_tr = ambil_config(p_csv);
        else
            cfg_tr = ekstrak_config_dari_csv(data_csv, ambil_config('normal'));
            fprintf('Parameter terdeteksi dari CSV (%s):\n', preset_transien);
            fprintf('L=%.1f m, theta=%.2f deg, Q=%.1f t/h, v0=%.2f m/s, a_start=%.2f m/s2, f=%.4f, mu=%.3f, T2=%.0f N\n\n', ...
                cfg_tr.L, cfg_tr.theta_deg, cfg_tr.Q, cfg_tr.v_0, ...
                cfg_tr.a_start, cfg_tr.f_idler, cfg_tr.mu_pulley, cfg_tr.T2_pasang);
        end
        t_akhir = max(25.0, ceil(raw_csv.t(end)));
    else
        ada_csv = false;
    end
end

tr = simulasi_transien_konveyor(cfg_tr, t_akhir, 0.05);

if ada_csv
    ref_csv = evaluasi_pada_waktu(cfg_tr, data_csv.t);

    [mae_v, rmse_v, rel_v] = hitung_galat(ref_csv.v_belt, data_csv.v_belt);
    [mae_w, rmse_w, rel_w] = hitung_galat(ref_csv.omega_p, data_csv.omega_p);
    [mae_a, rmse_a, rel_a] = hitung_galat(ref_csv.alpha_p, data_csv.alpha_p);
    [mae_tau, rmse_tau, rel_tau] = hitung_galat(ref_csv.tau_m, data_csv.tau_m);
    [mae_P, rmse_P, rel_P] = hitung_galat(ref_csv.P_motor, data_csv.P_motor);
    [mae_Fg, rmse_Fg, rel_Fg] = hitung_galat(ref_csv.F_g_kN, data_csv.F_g_kN);
    [mae_Ff, rmse_Ff, rel_Ff] = hitung_galat(ref_csv.F_f_idler_kN, data_csv.F_f_idler_kN);
    [mae_Fe, rmse_Fe, rel_Fe] = hitung_galat(ref_csv.F_e_kN, data_csv.F_e_kN);
    [mae_SF, rmse_SF, rel_SF] = hitung_galat(ref_csv.SF_slip, data_csv.SF_slip);
    [mae_md, rmse_md, rel_md] = hitung_galat(ref_csv.m_dot_aktual, data_csv.m_dot_aktual);

    tabel_galat = table( ...
        {'v_belt (m/s)'; 'omega_p (rad/s)'; 'alpha_p (rad/s2)'; 'tau_m (Nm)'; ...
         'P_motor (kW)'; 'F_g (kN)'; 'F_f_idler (kN)'; 'F_e (kN)'; 'SF_slip (-)'; 'm_dot (kg/s)'}, ...
        round([mae_v; mae_w; mae_a; mae_tau; mae_P; mae_Fg; mae_Ff; mae_Fe; mae_SF; mae_md], 5), ...
        round([rmse_v; rmse_w; rmse_a; rmse_tau; rmse_P; rmse_Fg; rmse_Ff; rmse_Fe; rmse_SF; rmse_md], 5), ...
        round([rel_v; rel_w; rel_a; rel_tau; rel_P; rel_Fg; rel_Ff; rel_Fe; rel_SF; rel_md], 4), ...
        'VariableNames', {'Variabel', 'MAE', 'RMSE', 'Galat_Maks_Relatif_pct'});
    fprintf('3. VALIDASI SILANG MATLAB (ANALITIK 1-DOF) vs CSV PYTHON (%s)\n', preset_transien);
    disp(tabel_galat);
else
    fprintf('Catatan: Berkas %s belum ditemukan di folder kerja (%s).\n\n', csv_path, pwd);
end

Q_vec = linspace(100.0, 1500.0, 71);
sens_Q_Ppk = zeros(size(Q_vec));
sens_Q_Pss = zeros(size(Q_vec));
sens_Q_SFmin = zeros(size(Q_vec));
sens_Q_SFss = zeros(size(Q_vec));
for k = 1:numel(Q_vec)
    cfg_s = ambil_config('normal');
    cfg_s.Q = Q_vec(k);
    pk_s = hitung_kondisi(cfg_s, cfg_s.v_0, cfg_s.a_start, 0.0);
    ss_s = hitung_kondisi(cfg_s, cfg_s.v_0, 0.0, 0.0);
    sens_Q_Ppk(k) = pk_s.P_motor;
    sens_Q_Pss(k) = ss_s.P_motor;
    sens_Q_SFmin(k) = pk_s.SF_slip;
    sens_Q_SFss(k) = ss_s.SF_slip;
end

theta_vec = linspace(0.0, 32.0, 65);
sens_th_Fg = zeros(size(theta_vec));
sens_th_Ff = zeros(size(theta_vec));
sens_th_Fess = zeros(size(theta_vec));
for k = 1:numel(theta_vec)
    cfg_s = ambil_config('normal');
    cfg_s.theta_deg = theta_vec(k);
    ss_s = hitung_kondisi(cfg_s, cfg_s.v_0, 0.0, 0.0);
    sens_th_Fg(k) = ss_s.F_g_kN;
    sens_th_Ff(k) = ss_s.F_f_idler_kN;
    sens_th_Fess(k) = ss_s.F_e_kN;
end
cfg_ref_base = ambil_config('normal');
theta_kritis = rad2deg(atan(cfg_ref_base.mu_pb));

mu_vec = linspace(0.10, 0.60, 51);
T2_levels = [20000.0, 35000.0, 50000.0];
sens_mu_SF = zeros(numel(T2_levels), numel(mu_vec));
for j = 1:numel(T2_levels)
    for k = 1:numel(mu_vec)
        cfg_s = ambil_config('normal');
        cfg_s.mu_pulley = mu_vec(k);
        cfg_s.T2_pasang = T2_levels(j);
        pk_s = hitung_kondisi(cfg_s, cfg_s.v_0, cfg_s.a_start, 0.0);
        sens_mu_SF(j, k) = pk_s.SF_slip;
    end
end

fig1 = figure('Name', 'Gambar 1 - Validasi Transien MATLAB vs Simulator Python', 'Color', 'w', 'Position', [60, 70, 1100, 690]);

subplot(2, 2, 1);
plot(tr.t, tr.v_belt, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
plot(tr.t, ones(size(tr.t)) * cfg_tr.v_0, ':', 'Color', c_abu, 'LineWidth', 1.4);
if ada_csv
    plot(data_csv.t, data_csv.v_belt, '--', 'Color', c_merah, 'LineWidth', 1.7);
    legend('MATLAB (1-DOF)', 'Target v_0', 'Simulator Python (CSV)', 'Location', 'southeast');
else
    legend('MATLAB (1-DOF)', 'Target v_0', 'Location', 'southeast');
end
grid on;
xlabel('Waktu t (s)');
ylabel('Kecepatan Belt v_{belt} (m/s)');
title(sprintf('Kecepatan Belt (%s)', preset_transien));

subplot(2, 2, 2);
plot(tr.t, tr.P_motor, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
if ada_csv
    plot(data_csv.t, data_csv.P_motor, '--', 'Color', c_merah, 'LineWidth', 1.7);
    legend('MATLAB (1-DOF)', 'Simulator Python (CSV)', 'Location', 'southeast');
else
    legend('P_{motor} MATLAB', 'Location', 'southeast');
end
grid on;
xlabel('Waktu t (s)');
ylabel('Daya Motor P_{motor} (kW)');
title('Profil Daya Motor Penggerak');

subplot(2, 2, 3);
plot(tr.t, tr.F_e_kN, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
plot(tr.t, tr.F_g_kN, '-', 'Color', c_hijau, 'LineWidth', 1.7);
plot(tr.t, tr.F_f_idler_kN, '-.', 'Color', c_oranye, 'LineWidth', 1.7);
if ada_csv
    plot(data_csv.t, data_csv.F_e_kN, '--', 'Color', c_merah, 'LineWidth', 1.6);
    legend('F_e MATLAB', 'F_g', 'F_f Idler', 'F_e Python (CSV)', 'Location', 'best');
else
    plot(tr.t, tr.F_in_trans_kN, ':', 'Color', c_ungu, 'LineWidth', 1.6);
    legend('F_e Total', 'F_g Gravitasi', 'F_f Idler', 'F_{in} Inersia', 'Location', 'best');
end
grid on;
xlabel('Waktu t (s)');
ylabel('Gaya (kN)');
title('Komponen Gaya Hambat & Tarik Efektif');

subplot(2, 2, 4);
plot(tr.t, tr.SF_slip, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
plot([tr.t(1), tr.t(end)], [1.0, 1.0], '--', 'Color', c_merah, 'LineWidth', 1.6);
if ada_csv
    plot(data_csv.t, data_csv.SF_slip, '--', 'Color', c_hijau, 'LineWidth', 1.7);
    legend('SF MATLAB', 'Batas Kritis SF = 1.0', 'SF Python (CSV)', 'Location', 'best');
else
    legend('SF_{slip} MATLAB', 'Batas Kritis SF = 1.0', 'Location', 'best');
end
grid on;
xlabel('Waktu t (s)');
ylabel('Safety Factor SF_{slip} (-)');
title('Faktor Keamanan Selip Euler-Eytelwein');
terapkan_gaya_cetak(fig1);

fig2 = figure('Name', 'Gambar 2 - Dinamika 4 Skenario Uji Konveyor', 'Color', 'w', 'Position', [100, 90, 1100, 670]);
for i = 1:n_sken
    subplot(2, 2, i);
    tr_i = hasil_sken{i}.tr;
    yyaxis left;
    plot(tr_i.t, tr_i.P_motor, '-', 'Color', c_biru, 'LineWidth', 2.0);
    ylabel('Daya Motor P_{motor} (kW)');
    ylim([0, max(tr_i.P_motor) * 1.18]);

    yyaxis right;
    plot(tr_i.t, tr_i.SF_slip, '--', 'Color', c_oranye, 'LineWidth', 1.9);
    hold on;
    plot([tr_i.t(1), tr_i.t(end)], [1.0, 1.0], ':', 'Color', c_merah, 'LineWidth', 1.5);
    ylabel('Safety Factor SF_{slip} (-)');
    ylim([0, max([max(tr_i.SF_slip), 1.2]) * 1.18]);

    grid on;
    xlabel('Waktu t (s)');
    title(sprintf('%s (P_{peak}=%.1f kW, SF_{min}=%.2f)', label_skenario{i}, P_peak_arr(i), SF_min_arr(i)));
    legend('P_{motor}', 'SF_{slip}', 'SF = 1.0', 'Location', 'best');
end
terapkan_gaya_cetak(fig2);

fig3 = figure('Name', 'Gambar 3 - Sensitivitas Parameter Konveyor 1-DOF', 'Color', 'w', 'Position', [140, 110, 1140, 400]);

subplot(1, 3, 1);
plot(Q_vec, sens_Q_Ppk, '-', 'Color', c_merah, 'LineWidth', 2.0);
hold on;
plot(Q_vec, sens_Q_Pss, '-', 'Color', c_biru, 'LineWidth', 2.0);
plot(sc_Q(1:3), sc_Ppk(1:3), 'o', 'Color', c_merah, 'MarkerSize', 6, 'MarkerFaceColor', c_merah);
plot(sc_Q(1:3), sc_Pss(1:3), 's', 'Color', c_biru, 'MarkerSize', 6, 'MarkerFaceColor', c_biru);
grid on;
xlabel('Kapasitas Angkut Q (t/h)');
ylabel('Daya Motor (kW)');
title('Pengaruh Kapasitas Q terhadap Daya');
legend('P_{peak} Start-up', 'P_{ss} Tunak', 'Titik Study Case', 'Location', 'northwest');

subplot(1, 3, 2);
plot(theta_vec, sens_th_Fess, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
plot(theta_vec, sens_th_Fg, '-', 'Color', c_hijau, 'LineWidth', 1.8);
plot(theta_vec, sens_th_Ff, '--', 'Color', c_oranye, 'LineWidth', 1.8);
plot([theta_kritis, theta_kritis], [0, max(sens_th_Fess) * 1.1], ':', 'Color', c_merah, 'LineWidth', 1.7);
grid on;
xlabel('Sudut Kemiringan \theta (deg)');
ylabel('Gaya Tunak (kN)');
title('Pengaruh \theta & Batas Back-Slip');
legend('F_{e,ss}', 'F_g', 'F_f Idler', sprintf('\\theta_{kritis}=%.1f^\\circ', theta_kritis), 'Location', 'northwest');

subplot(1, 3, 3);
plot(mu_vec, sens_mu_SF(1, :), '--', 'Color', c_oranye, 'LineWidth', 1.9);
hold on;
plot(mu_vec, sens_mu_SF(2, :), '-', 'Color', c_biru, 'LineWidth', 2.0);
plot(mu_vec, sens_mu_SF(3, :), '-', 'Color', c_hijau, 'LineWidth', 1.9);
plot([mu_vec(1), mu_vec(end)], [1.0, 1.0], '--', 'Color', c_merah, 'LineWidth', 1.7);
grid on;
xlabel('Koefisien Gesek Pulley \mu (-)');
ylabel('SF_{min} Start-up (-)');
title('Margin Selip Euler-Eytelwein');
legend('T_2 = 20 kN', 'T_2 = 35 kN (Base)', 'T_2 = 50 kN', 'Batas SF = 1.0', 'Location', 'northwest');
terapkan_gaya_cetak(fig3);

fig4 = figure('Name', 'Gambar 4 - Ringkasan 4 Skenario Daya dan Safety Factor', 'Color', 'w', 'Position', [180, 130, 1100, 450]);

subplot(1, 2, 1);
b1 = bar([P_peak_arr, P_ss_arr], 'grouped');
b1(1).FaceColor = [0.75 0.14 0.14];
b1(1).EdgeColor = [0 0 0];
b1(1).LineWidth = 0.9;
b1(2).FaceColor = [0.10 0.35 0.68];
b1(2).EdgeColor = [0 0 0];
b1(2).LineWidth = 0.9;
set(gca, 'XTickLabel', label_skenario);
xtickangle(15);
ylabel('Daya Motor (kW)');
title('Perbandingan Daya Puncak vs Daya Tunak');
legend('P_{peak} (Start-up)', 'P_{ss} (Tunak)', 'Location', 'northwest');
grid on;
for i = 1:n_sken
    text(i - 0.15, P_peak_arr(i) + max(P_peak_arr) * 0.03, sprintf('%.0f', P_peak_arr(i)), ...
        'HorizontalAlignment', 'center', 'FontWeight', 'bold', 'FontSize', 8.5, 'Color', [0 0 0]);
    text(i + 0.15, P_ss_arr(i) + max(P_peak_arr) * 0.03, sprintf('%.0f', P_ss_arr(i)), ...
        'HorizontalAlignment', 'center', 'FontWeight', 'bold', 'FontSize', 8.5, 'Color', [0 0 0]);
end
ylim([0, max(P_peak_arr) * 1.18]);

subplot(1, 2, 2);
b2 = bar([SF_min_arr, SF_ss_arr], 'grouped');
b2(1).FaceColor = [0.82 0.42 0.04];
b2(1).EdgeColor = [0 0 0];
b2(1).LineWidth = 0.9;
b2(2).FaceColor = [0.05 0.48 0.28];
b2(2).EdgeColor = [0 0 0];
b2(2).LineWidth = 0.9;
hold on;
plot([0.5, n_sken + 0.5], [1.0, 1.0], '--', 'Color', c_merah, 'LineWidth', 2.0);
set(gca, 'XTickLabel', label_skenario);
xtickangle(15);
ylabel('Safety Factor SF_{slip} (-)');
title('Pemeriksaan Batas Selip Euler-Eytelwein');
legend('SF_{min} (Start-up)', 'SF_{ss} (Tunak)', 'Batas Kritis SF = 1.0', 'Location', 'northeast');
grid on;
for i = 1:n_sken
    text(i - 0.15, SF_min_arr(i) + max(SF_ss_arr) * 0.03, sprintf('%.2f', SF_min_arr(i)), ...
        'HorizontalAlignment', 'center', 'FontWeight', 'bold', 'FontSize', 8.5, 'Color', [0 0 0]);
    text(i + 0.15, SF_ss_arr(i) + max(SF_ss_arr) * 0.03, sprintf('%.2f', SF_ss_arr(i)), ...
        'HorizontalAlignment', 'center', 'FontWeight', 'bold', 'FontSize', 8.5, 'Color', [0 0 0]);
end
ylim([0, max(SF_ss_arr) * 1.18]);
terapkan_gaya_cetak(fig4);

out_dir = 'output_fig';
if ~exist(out_dir, 'dir')
    mkdir(out_dir);
end

daftar_fig = [fig1, fig2, fig3, fig4];
nama_file = { ...
    'gambar1_validasi_transien_conveyor', ...
    'gambar2_dinamika_4_skenario_conveyor', ...
    'gambar3_sensitivitas_conveyor', ...
    'gambar4_ringkasan_4_skenario_conveyor'};

for k = 1:numel(daftar_fig)
    f = daftar_fig(k);
    savefig(f, fullfile(out_dir, [nama_file{k}, '.fig']));
    if exist('exportgraphics', 'file')
        exportgraphics(f, fullfile(out_dir, [nama_file{k}, '.png']), 'Resolution', 300, 'BackgroundColor', 'white');
    else
        print(f, fullfile(out_dir, [nama_file{k}, '.png']), '-dpng', '-r300');
    end
end
fprintf('Grafik tersimpan di folder: %s\n', fullfile(pwd, out_dir));

csv_dir = 'output_csv';
if ~exist(csv_dir, 'dir')
    mkdir(csv_dir);
end

writetable(tabel_skenario, fullfile(csv_dir, 'matlab_conveyor_4_skenario.csv'));
writetable(tabel_study_cases, fullfile(csv_dir, 'matlab_conveyor_study_cases.csv'));
writetable(struct2table(tr), fullfile(csv_dir, 'matlab_conveyor_transien.csv'));

tabel_sens_Q = table( ...
    Q_vec(:), sens_Q_Ppk(:), sens_Q_Pss(:), sens_Q_SFmin(:), sens_Q_SFss(:), ...
    'VariableNames', {'Q_th', 'P_peak_kW', 'P_ss_kW', 'SF_min', 'SF_ss'});
writetable(tabel_sens_Q, fullfile(csv_dir, 'matlab_conveyor_sensitivitas_Q.csv'));

if ada_csv
    writetable(tabel_galat, fullfile(csv_dir, 'matlab_conveyor_galat_vs_python.csv'));
end
fprintf('Data CSV MATLAB tersimpan di folder: %s\n', fullfile(pwd, csv_dir));

function terapkan_gaya_cetak(fig)
    set(fig, 'Color', [1 1 1], 'InvertHardcopy', 'off');

    axes_list = findall(fig, 'Type', 'axes');
    for k = 1:numel(axes_list)
        ax = axes_list(k);
        set(ax, ...
            'Color', [1 1 1], ...
            'Box', 'on', ...
            'LineWidth', 1.0, ...
            'FontSize', 10, ...
            'GridColor', [0.2 0.2 0.2], ...
            'GridAlpha', 0.28, ...
            'MinorGridColor', [0.3 0.3 0.3], ...
            'MinorGridAlpha', 0.18);
        ax.XAxis.Color = [0 0 0];
        ax.XLabel.Color = [0 0 0];
        ax.XLabel.FontWeight = 'bold';
        ax.XLabel.FontSize = 10;
        ax.Title.Color = [0 0 0];
        ax.Title.FontWeight = 'bold';
        ax.Title.FontSize = 11;
        for m = 1:numel(ax.YAxis)
            ax.YAxis(m).Color = [0 0 0];
            ax.YAxis(m).Label.Color = [0 0 0];
            ax.YAxis(m).Label.FontWeight = 'bold';
            ax.YAxis(m).Label.FontSize = 10;
        end
    end

    lgd_list = findall(fig, 'Type', 'legend');
    for k = 1:numel(lgd_list)
        set(lgd_list(k), ...
            'Color', [1 1 1], ...
            'TextColor', [0 0 0], ...
            'EdgeColor', [0.15 0.15 0.15], ...
            'LineWidth', 0.8, ...
            'FontSize', 8.5);
    end

    txt_list = findall(fig, 'Type', 'text');
    for k = 1:numel(txt_list)
        set(txt_list(k), 'Color', [0 0 0]);
    end
end

function cfg = ambil_config(nama_preset)
    cfg.L = 250.0;
    cfg.theta_deg = 12.0;
    cfg.R_p = 0.40;
    cfg.R_tail = 0.32;
    cfg.R_i = 0.08;
    cfg.s_i = 1.25;
    cfg.beta_deg = 210.0;

    cfg.Q = 600.0;
    cfg.v_0 = 2.50;
    cfg.a_start = 0.20;
    cfg.m_b = 32.0;
    cfg.m_i = 18.0;
    cfg.I_p = 45.0;
    cfg.I_tail = 25.0;
    cfg.I_i = 0.04;
    cfg.I_g = 8.0;
    cfg.I_m = 2.2;

    cfg.i_g = 25.0;
    cfg.eta = 0.90;
    cfg.f_idler = 0.022;
    cfg.mu_pulley = 0.35;
    cfg.mu_pb = 0.52;
    cfg.T2_pasang = 35000.0;
    cfg.g = 9.81;

    if strcmp(nama_preset, 'avalanche')
        cfg.theta_deg = 24.0;
        cfg.Q = 700.0;
        cfg.v_0 = 2.50;
        cfg.a_start = 0.20;
        cfg.mu_pb = 0.22;
        cfg.mu_pulley = 0.42;
        cfg.T2_pasang = 45000.0;
        cfg.f_idler = 0.022;
    elseif strcmp(nama_preset, 'pulley_slip')
        cfg.theta_deg = 14.0;
        cfg.Q = 650.0;
        cfg.v_0 = 2.50;
        cfg.a_start = 0.20;
        cfg.mu_pb = 0.52;
        cfg.mu_pulley = 0.14;
        cfg.T2_pasang = 14000.0;
        cfg.f_idler = 0.024;
    elseif strcmp(nama_preset, 'overload')
        cfg.theta_deg = 16.0;
        cfg.Q = 1450.0;
        cfg.v_0 = 2.50;
        cfg.a_start = 0.25;
        cfg.mu_pb = 0.48;
        cfg.mu_pulley = 0.40;
        cfg.T2_pasang = 48000.0;
        cfg.f_idler = 0.025;
    end
end

function flag = baca_kolom_bool(col)
    if islogical(col)
        flag = any(col);
    elseif isnumeric(col)
        flag = any(col ~= 0);
    else
        s = lower(strtrim(string(col)));
        flag = any(s == "true" | s == "1");
    end
end

function cfg = ekstrak_config_dari_csv(data_csv, base_cfg)
    cfg = base_cfg;
    ph = lower(strtrim(string(data_csv.phase)));
    m_v = (data_csv.v_belt > 0.05) & (data_csv.omega_p > 0.05);
    m_st = (ph == "startup") & (data_csv.alpha_p > 1e-4);
    m_ss = (ph == "steady");
    mat_slip = baca_kolom_bool(data_csv.material_slipping);

    if any(m_v)
        cfg.R_p = round(median(data_csv.v_belt(m_v) ./ data_csv.omega_p(m_v)), 3);
    end

    if any(m_ss)
        cfg.v_0 = round(median(data_csv.v_belt(m_ss)), 2);
    else
        cfg.v_0 = round(max(data_csv.v_belt), 2);
    end

    if any(m_st)
        cfg.a_start = round(median(data_csv.alpha_p(m_st)) * cfg.R_p, 2);
    end

    m_trans_est = NaN;
    if any(m_st)
        m_trans_est = median((data_csv.F_in_trans_kN(m_st) * 1000.0) ./ (data_csv.alpha_p(m_st) * cfg.R_p));
    end

    if ~mat_slip && any(m_ss)
        cfg.Q = round(median(data_csv.m_dot_aktual(m_ss)) * 3.6, 1);
        m_mat_per_m = (cfg.Q / 3.6) / max(0.2, cfg.v_0);
        if ~isnan(m_trans_est)
            L_est = m_trans_est / max(1e-6, m_mat_per_m + 2.0 * cfg.m_b);
            if L_est >= 20.0 && L_est <= 2000.0
                cfg.L = round(L_est, 1);
            end
        end
    elseif ~mat_slip && any(m_v)
        m_mat_per_m = median(data_csv.m_dot_aktual(m_v) ./ data_csv.v_belt(m_v));
        cfg.Q = round(m_mat_per_m * cfg.v_0 * 3.6, 1);
        if ~isnan(m_trans_est)
            L_est = m_trans_est / max(1e-6, m_mat_per_m + 2.0 * cfg.m_b);
            if L_est >= 20.0 && L_est <= 2000.0
                cfg.L = round(L_est, 1);
            end
        end
    else
        if isnan(m_trans_est)
            N_i0 = max(1, floor(cfg.L / cfg.s_i));
            I_rot0 = cfg.I_p + cfg.I_g + (cfg.i_g^2) * cfg.I_m ...
                + cfg.I_tail * (cfg.R_p / cfg.R_tail)^2 ...
                + N_i0 * cfg.I_i * (cfg.R_p / cfg.R_i)^2;
            m_trans_est = (median(data_csv.J_sys) - I_rot0) / (cfg.R_p^2);
        end
        m_mat_total_est = max(1.0, m_trans_est - 2.0 * cfg.m_b * cfg.L);
        cfg.Q = round((m_mat_total_est / cfg.L) * cfg.v_0 * 3.6, 1);
    end

    m_mat_per_m = (cfg.Q / 3.6) / max(0.2, cfg.v_0);
    m_mat_total = m_mat_per_m * cfg.L;
    F_g_N = median(data_csv.F_g_kN) * 1000.0;
    F_f_N = median(data_csv.F_f_idler_kN) * 1000.0;

    if ~mat_slip
        sin_th = max(-1.0, min(1.0, F_g_N / max(1.0, m_mat_total * cfg.g)));
        cfg.theta_deg = round(rad2deg(asin(sin_th)), 2);
    else
        cfg.theta_deg = 24.0;
        cos_th_tmp = cos(deg2rad(cfg.theta_deg));
        cfg.mu_pb = round(F_g_N / max(1.0, m_mat_total * cfg.g * cos_th_tmp), 3);
    end

    cos_th = cos(deg2rad(cfg.theta_deg));
    denom_f = cfg.g * cos_th * cfg.L * (m_mat_per_m + 2.0 * cfg.m_b + cfg.m_i);
    if denom_f > 1.0
        cfg.f_idler = round(F_f_N / denom_f, 4);
    end

    if any(m_ss)
        F_e_ss_N = median(data_csv.F_e_kN(m_ss)) * 1000.0;
        tau_ss_med = median(data_csv.tau_m(m_ss));
        if tau_ss_med > 1.0
            ig_eta_est = (F_e_ss_N * cfg.R_p) / tau_ss_med;
            if abs(ig_eta_est - cfg.i_g * cfg.eta) > 0.05
                ig_cand = round(ig_eta_est / cfg.eta);
                if ig_cand >= 5 && ig_cand <= 80 && abs(ig_cand * cfg.eta - ig_eta_est) < 0.08
                    cfg.i_g = ig_cand;
                else
                    eta_cand = ig_eta_est / cfg.i_g;
                    if eta_cand >= 0.5 && eta_cand <= 1.0
                        cfg.eta = round(eta_cand, 3);
                    end
                end
            end
        end
    end

    if any(m_st) && any(m_ss)
        SF1 = median(data_csv.SF_slip(m_st));
        Fe1 = median(data_csv.F_e_kN(m_st)) * 1000.0;
        SF2 = median(data_csv.SF_slip(m_ss));
        Fe2 = median(data_csv.F_e_kN(m_ss)) * 1000.0;
        if abs(SF2 - SF1) > 1e-4
            T2_est = (SF1 * Fe1 - SF2 * Fe2) / (SF2 - SF1);
            if T2_est >= 2000.0 && T2_est <= 150000.0
                cfg.T2_pasang = round(T2_est, 1);
            end
        end
        exp_est = SF2 * (1.0 + max(0.0, Fe2) / cfg.T2_pasang);
        if exp_est > 1.0
            cfg.mu_pulley = round(log(exp_est) / deg2rad(cfg.beta_deg), 3);
        end
    else
        SF_med = median(data_csv.SF_slip);
        Fe_med = median(data_csv.F_e_kN) * 1000.0;
        exp_est = SF_med * (1.0 + max(0.0, Fe_med) / cfg.T2_pasang);
        if exp_est > 1.0
            cfg.mu_pulley = round(log(exp_est) / deg2rad(cfg.beta_deg), 3);
        end
    end
end

function [mae, rmse, max_rel_pct] = hitung_galat(ref_vec, test_vec)
    selisih = abs(ref_vec - test_vec);
    mae = mean(selisih);
    rmse = sqrt(mean(selisih.^2));
    denom = max(abs(ref_vec));
    if denom > 1e-12
        max_rel_pct = max(selisih) / denom * 100.0;
    else
        max_rel_pct = 0.0;
    end
end

function p = parameter_dasar(cfg)
    th = deg2rad(cfg.theta_deg);
    p.sin_th = sin(th);
    p.cos_th = cos(th);
    p.exp_mu_beta = exp(cfg.mu_pulley * deg2rad(cfg.beta_deg));

    m_dot_target = cfg.Q / 3.6;
    N_i = max(1, floor(cfg.L / cfg.s_i));
    p.m_mat_per_m = m_dot_target / max(0.2, cfg.v_0);
    p.m_mat_total = p.m_mat_per_m * cfg.L;
    p.m_trans = p.m_mat_total + 2.0 * cfg.m_b * cfg.L;

    I_rot_drive = cfg.I_p + cfg.I_g + (cfg.i_g^2) * cfg.I_m;
    I_rot_tail_idler = cfg.I_tail * (cfg.R_p / cfg.R_tail)^2 + N_i * cfg.I_i * (cfg.R_p / cfg.R_i)^2;
    p.I_rot_eq = I_rot_drive + I_rot_tail_idler;
    p.J_sys = p.I_rot_eq + p.m_trans * (cfg.R_p^2);

    F_g_ideal = p.m_mat_total * cfg.g * p.sin_th;
    F_fric_max_mat = cfg.mu_pb * p.m_mat_total * cfg.g * p.cos_th;
    p.material_slipping = F_g_ideal > F_fric_max_mat;
    if p.material_slipping
        p.F_g = F_fric_max_mat;
    else
        p.F_g = F_g_ideal;
    end
    p.F_f_idler = cfg.f_idler * cfg.g * p.cos_th * cfg.L * (p.m_mat_per_m + 2.0 * cfg.m_b + cfg.m_i);
    p.F_e_ss = p.F_g + p.F_f_idler;
    p.a_bulk = cfg.g * (cfg.mu_pb * p.cos_th - p.sin_th);
end

function k = hitung_kondisi(cfg, v_belt, a_curr, t_now)
    p = parameter_dasar(cfg);

    F_in_trans = p.m_trans * a_curr;
    F_e = p.F_e_ss + F_in_trans;

    omega_p = v_belt / cfg.R_p;
    alpha_p = a_curr / cfg.R_p;
    tau_shaft = p.F_e_ss * cfg.R_p + p.J_sys * alpha_p;
    tau_m = tau_shaft / (cfg.i_g * cfg.eta);
    P_motor = (tau_m * (cfg.i_g * omega_p)) / 1000.0;
    SF_slip = p.exp_mu_beta / (1.0 + max(0.0, F_e) / max(1.0, cfg.T2_pasang));

    if p.material_slipping
        v_bulk = max(-3.0, min(v_belt, p.a_bulk * t_now));
    else
        v_bulk = v_belt;
    end
    m_dot_aktual = p.m_mat_per_m * max(0.0, v_bulk);

    k.v_belt = v_belt;
    k.omega_p = omega_p;
    k.alpha_p = alpha_p;
    k.tau_m = tau_m;
    k.P_motor = P_motor;
    k.F_g_kN = p.F_g / 1000.0;
    k.F_f_idler_kN = p.F_f_idler / 1000.0;
    k.F_in_trans_kN = F_in_trans / 1000.0;
    k.F_e_kN = F_e / 1000.0;
    k.J_sys = p.J_sys;
    k.SF_slip = SF_slip;
    k.m_dot_aktual = m_dot_aktual;
    k.pulley_slipping = SF_slip < 1.0;
    k.material_slipping = p.material_slipping;
end

function out = evaluasi_pada_waktu(cfg, t_vec)
    t_col = t_vec(:);
    N = numel(t_col);
    t_start = cfg.v_0 / cfg.a_start;

    out.t = t_col;
    out.v_belt = zeros(N, 1);
    out.omega_p = zeros(N, 1);
    out.alpha_p = zeros(N, 1);
    out.tau_m = zeros(N, 1);
    out.P_motor = zeros(N, 1);
    out.F_g_kN = zeros(N, 1);
    out.F_f_idler_kN = zeros(N, 1);
    out.F_in_trans_kN = zeros(N, 1);
    out.F_e_kN = zeros(N, 1);
    out.SF_slip = zeros(N, 1);
    out.m_dot_aktual = zeros(N, 1);

    for i = 1:N
        t_i = t_col(i);
        if t_i <= t_start + 1e-6
            a_curr = cfg.a_start;
            v_belt = min(cfg.v_0, cfg.a_start * t_i);
        else
            a_curr = 0.0;
            v_belt = cfg.v_0;
        end
        k = hitung_kondisi(cfg, v_belt, a_curr, t_i);
        out.v_belt(i) = k.v_belt;
        out.omega_p(i) = k.omega_p;
        out.alpha_p(i) = k.alpha_p;
        out.tau_m(i) = k.tau_m;
        out.P_motor(i) = k.P_motor;
        out.F_g_kN(i) = k.F_g_kN;
        out.F_f_idler_kN(i) = k.F_f_idler_kN;
        out.F_in_trans_kN(i) = k.F_in_trans_kN;
        out.F_e_kN(i) = k.F_e_kN;
        out.SF_slip(i) = k.SF_slip;
        out.m_dot_aktual(i) = k.m_dot_aktual;
    end
end

function out = simulasi_transien_konveyor(cfg, t_end, dt)
    t_start = cfg.v_0 / cfg.a_start;
    t_base = (0:dt:t_end).';
    if t_start > 0.0 && t_start < t_end
        t_vec = unique([t_base; t_start; t_start + 1e-4]);
    else
        t_vec = t_base;
    end
    out = evaluasi_pada_waktu(cfg, t_vec);
end