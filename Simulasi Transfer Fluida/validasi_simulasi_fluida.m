clear;
clc;
close all;

c_biru = [0.05 0.22 0.60];
c_merah = [0.75 0.08 0.08];
c_oranye = [0.78 0.35 0.00];
c_hijau = [0.00 0.45 0.22];
c_ungu = [0.45 0.05 0.55];
c_abu = [0.15 0.15 0.15];

nama_preset = {'normal', 'venturi_cavitation', 'arm_apex', 'heavy_crude'};
label_skenario = {'Normal Loading', 'Kavitasi Venturi', 'Arm Ekstrem 86 deg', 'Heavy Crude 180 cSt'};
n_sken = numel(nama_preset);

hasil_tunak = cell(n_sken, 1);
Q_arr = zeros(n_sken, 1);
v1_arr = zeros(n_sken, 1);
v2_arr = zeros(n_sken, 1);
Re_arr = zeros(n_sken, 1);
dp_arr = zeros(n_sken, 1);
pt101_arr = zeros(n_sken, 1);
pt102_arr = zeros(n_sken, 1);
pleher_arr = zeros(n_sken, 1);
pt102_abs_arr = zeros(n_sken, 1);
pvap_arr = zeros(n_sken, 1);
kav_vent = false(n_sken, 1);
kav_arm = false(n_sken, 1);

for i = 1:n_sken
    cfg = ambil_config(nama_preset{i});
    Q_ss = cari_debit_tunak(cfg, cfg.h1_init, cfg.h2_init);
    h = hitung_hidrolika(cfg, Q_ss, cfg.h1_init, cfg.h2_init, 0.0);
    hasil_tunak{i} = struct('cfg', cfg, 'h', h);

    Q_arr(i) = h.Q_m3h;
    v1_arr(i) = h.v_pipe;
    v2_arr(i) = h.v_throat;
    Re_arr(i) = h.Re;
    dp_arr(i) = h.dp_venturi_kpa;
    pt101_arr(i) = h.p_pt101_barg;
    pt102_arr(i) = h.p_pt102_barg;
    pleher_arr(i) = h.p_throat_abs_kpa;
    pt102_abs_arr(i) = h.p_pt102_bara * 100.0;
    pvap_arr(i) = cfg.p_vap_kpa;
    kav_vent(i) = h.venturi_cavitation_risk;
    kav_arm(i) = h.arm_cavitation_risk;
end

tabel_skenario = table( ...
    label_skenario(:), round(Q_arr, 1), round(v1_arr, 2), round(v2_arr, 2), ...
    round(Re_arr, 0), round(dp_arr, 1), round(pt101_arr, 2), round(pt102_arr, 2), ...
    round(pleher_arr, 1), round(pt102_abs_arr, 1), kav_vent, kav_arm, ...
    'VariableNames', {'Skenario', 'Q_m3h', 'v1_ms', 'v2_ms', 'Re', ...
    'dp_kPa', 'PT101_barg', 'PT102_barg', 'pLeher_kPa', 'pPT102_kPa', 'Kav_Venturi', 'Kav_Arm'});
disp(tabel_skenario);

csv_path = 'fluid_transfer_telemetry.csv';
ada_csv = isfile(csv_path);
preset_transien = 'normal';
t_akhir = 30.0;
data_csv = [];
cfg_tr = ambil_config(preset_transien);

if ada_csv
    raw_csv = readtable(csv_path, 'TextType', 'string');
    if height(raw_csv) >= 2 && raw_csv.t(end) > raw_csv.t(1)
        data_csv = raw_csv;
        p_csv = char(raw_csv.preset(1));
        if ismember(p_csv, nama_preset)
            preset_transien = p_csv;
            cfg_tr = ambil_config(preset_transien);
        else
            preset_transien = p_csv;
            cfg_tr = ekstrak_config_dari_csv(data_csv, ambil_config('normal'));
            fprintf('Parameter terdeteksi dari CSV (%s):\n', preset_transien);
            fprintf('rho=%.0f kg/m3, nu=%.1f cSt, beta=%.2f, Cd=%.3f, pompa=%.0f%%, katup=%.0f%%, arm=%.0f deg, tau=%.1f s\n\n', ...
                cfg_tr.rho, cfg_tr.nu_cst, cfg_tr.beta, cfg_tr.C_d, ...
                cfg_tr.pump_speed_pct, cfg_tr.valve_open_pct, cfg_tr.arm_angle_deg, cfg_tr.tau_inertial);
        end
        t_akhir = max(30.0, ceil(raw_csv.t(end)));
    else
        ada_csv = false;
    end
end

tr = simulasi_transien_rk4(cfg_tr, t_akhir, 0.05);

if ada_csv
    Q_ref = interp1(tr.t, tr.Q_m3h, data_csv.t, 'linear', 'extrap');
    v1_ref = interp1(tr.t, tr.v_pipe, data_csv.t, 'linear', 'extrap');
    v2_ref = interp1(tr.t, tr.v_throat, data_csv.t, 'linear', 'extrap');
    pt101_ref = interp1(tr.t, tr.p_pt101_barg, data_csv.t, 'linear', 'extrap');
    pt102_ref = interp1(tr.t, tr.p_pt102_barg, data_csv.t, 'linear', 'extrap');
    dp_ref = interp1(tr.t, tr.dp_venturi_kpa, data_csv.t, 'linear', 'extrap');
    pleher_ref = interp1(tr.t, tr.p_throat_abs_kpa, data_csv.t, 'linear', 'extrap');
    t1_ref = interp1(tr.t, tr.tank1_pct, data_csv.t, 'linear', 'extrap');
    t2_ref = interp1(tr.t, tr.tanker_pct, data_csv.t, 'linear', 'extrap');

    [mae_Q, rmse_Q, rel_Q] = hitung_galat(Q_ref, data_csv.Q_m3h);
    [mae_v1, rmse_v1, rel_v1] = hitung_galat(v1_ref, data_csv.v_pipe_ms);
    [mae_v2, rmse_v2, rel_v2] = hitung_galat(v2_ref, data_csv.v_throat_ms);
    [mae_p1, rmse_p1, rel_p1] = hitung_galat(pt101_ref, data_csv.p_pt101_barg);
    [mae_p2, rmse_p2, rel_p2] = hitung_galat(pt102_ref, data_csv.p_pt102_barg);
    [mae_dp, rmse_dp, rel_dp] = hitung_galat(dp_ref, data_csv.dp_venturi_kpa);
    [mae_pl, rmse_pl, rel_pl] = hitung_galat(pleher_ref, data_csv.p_throat_abs_kpa);
    [mae_t1, rmse_t1, rel_t1] = hitung_galat(t1_ref, data_csv.tank1_pct);
    [mae_t2, rmse_t2, rel_t2] = hitung_galat(t2_ref, data_csv.tanker_pct);

    tabel_galat = table( ...
        {'Q (m3/h)'; 'v1 pipa (m/s)'; 'v2 leher (m/s)'; 'PT-101 (barg)'; 'PT-102 (barg)'; ...
         'dp Venturi (kPa)'; 'p_leher abs (kPa)'; 'Tangki Darat (%)'; 'Kapal Tanker (%)'}, ...
        round([mae_Q; mae_v1; mae_v2; mae_p1; mae_p2; mae_dp; mae_pl; mae_t1; mae_t2], 4), ...
        round([rmse_Q; rmse_v1; rmse_v2; rmse_p1; rmse_p2; rmse_dp; rmse_pl; rmse_t1; rmse_t2], 4), ...
        round([rel_Q; rel_v1; rel_v2; rel_p1; rel_p2; rel_dp; rel_pl; rel_t1; rel_t2], 4), ...
        'VariableNames', {'Variabel', 'MAE', 'RMSE', 'Galat_Maks_Relatif_pct'});
    fprintf('Validasi Silang MATLAB (RK4) vs CSV Python (Skenario: %s)\n', preset_transien);
    disp(tabel_galat);
end

beta_vec = linspace(0.30, 0.75, 91);
cfg_sens = ambil_config('normal');
cfg_sens.pump_speed_pct = 85.0;
cfg_sens.valve_open_pct = 90.0;
cfg_sens.p_vap_kpa = 12.5;

sens_v2 = zeros(size(beta_vec));
sens_dp = zeros(size(beta_vec));
sens_pleher = zeros(size(beta_vec));

for k = 1:numel(beta_vec)
    cfg_s = cfg_sens;
    cfg_s.beta = beta_vec(k);
    Q_s = cari_debit_tunak(cfg_s, cfg_s.h1_init, cfg_s.h2_init);
    h_s = hitung_hidrolika(cfg_s, Q_s, cfg_s.h1_init, cfg_s.h2_init, 0.0);
    sens_v2(k) = h_s.v_throat;
    sens_dp(k) = h_s.dp_venturi_kpa;
    sens_pleher(k) = h_s.p_throat_abs_kpa;
end

beta_titik = [0.40, 0.55, 0.70];
titik_v2 = zeros(size(beta_titik));
titik_dp = zeros(size(beta_titik));
titik_pleher = zeros(size(beta_titik));
for k = 1:numel(beta_titik)
    cfg_s = cfg_sens;
    cfg_s.beta = beta_titik(k);
    Q_s = cari_debit_tunak(cfg_s, cfg_s.h1_init, cfg_s.h2_init);
    h_s = hitung_hidrolika(cfg_s, Q_s, cfg_s.h1_init, cfg_s.h2_init, 0.0);
    titik_v2(k) = h_s.v_throat;
    titik_dp(k) = h_s.dp_venturi_kpa;
    titik_pleher(k) = h_s.p_throat_abs_kpa;
end

fig1 = figure('Name', 'Gambar 1 - Validasi Transien MATLAB vs Simulator Python', 'Color', 'w', 'Position', [60, 70, 1080, 680]);

subplot(2, 2, 1);
plot(tr.t, tr.Q_m3h, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
plot(tr.t, tr.Q_target_m3h, ':', 'Color', c_abu, 'LineWidth', 1.4);
if ada_csv
    plot(data_csv.t, data_csv.Q_m3h, '--', 'Color', c_merah, 'LineWidth', 1.7);
    legend('MATLAB (RK4)', 'Target Tunak', 'Simulator Python (CSV)', 'Location', 'southeast');
else
    legend('MATLAB (RK4)', 'Target Tunak', 'Location', 'southeast');
end
grid on;
xlabel('Waktu t (s)');
ylabel('Debit Q (m^3/h)');
title(sprintf('Laju Aliran FT-101 (%s)', preset_transien));

subplot(2, 2, 2);
plot(tr.t, tr.p_pt101_barg, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
plot(tr.t, tr.p_pt102_barg, '-', 'Color', c_oranye, 'LineWidth', 2.0);
if ada_csv
    plot(data_csv.t, data_csv.p_pt101_barg, '--', 'Color', c_hijau, 'LineWidth', 1.6);
    plot(data_csv.t, data_csv.p_pt102_barg, '--', 'Color', c_merah, 'LineWidth', 1.6);
    legend('PT-101 MATLAB', 'PT-102 MATLAB', 'PT-101 Python', 'PT-102 Python', 'Location', 'best');
else
    legend('PT-101 (Hulu)', 'PT-102 (Puncak Arm)', 'Location', 'best');
end
grid on;
xlabel('Waktu t (s)');
ylabel('Tekanan Gauge (barg)');
title('Tekanan PT-101 vs PT-102');

subplot(2, 2, 3);
plot(tr.t, tr.dp_venturi_kpa, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
if ada_csv
    plot(data_csv.t, data_csv.dp_venturi_kpa, '--', 'Color', c_merah, 'LineWidth', 1.7);
    legend('MATLAB (RK4)', 'Simulator Python (CSV)', 'Location', 'southeast');
else
    legend('\Delta p Venturi (MATLAB)', 'Location', 'southeast');
end
grid on;
xlabel('Waktu t (s)');
ylabel('\Delta p Venturi (kPa)');
title('Beda Tekanan Diferensial PDT-101');

subplot(2, 2, 4);
yyaxis left;
plot(tr.t, tr.tank1_pct, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
if ada_csv
    plot(data_csv.t, data_csv.tank1_pct, '--', 'Color', c_hijau, 'LineWidth', 1.6);
end
ylabel('Tangki Darat LT-101 (%)');
yyaxis right;
plot(tr.t, tr.tanker_pct, '-', 'Color', c_oranye, 'LineWidth', 2.0);
hold on;
if ada_csv
    plot(data_csv.t, data_csv.tanker_pct, '--', 'Color', c_merah, 'LineWidth', 1.6);
    legend('Darat MATLAB', 'Darat Python', 'Tanker MATLAB', 'Tanker Python', 'Location', 'best');
else
    legend('Tangki Darat (LT-101)', 'Kapal Tanker (LT-102)', 'Location', 'best');
end
ylabel('Kapal Tanker LT-102 (%)');
grid on;
xlabel('Waktu t (s)');
title('Perubahan Level Tangki Darat vs Tanker');
terapkan_gaya_cetak(fig1);

fig2 = figure('Name', 'Gambar 2 - Profil HGL dan EGL 4 Skenario', 'Color', 'w', 'Position', [100, 90, 1080, 660]);
for i = 1:n_sken
    subplot(2, 2, i);
    h = hasil_tunak{i}.h;
    plot(h.hgl_x, h.hgl, '-o', 'Color', c_biru, 'LineWidth', 1.9, 'MarkerSize', 5.5, 'MarkerFaceColor', c_biru);
    hold on;
    plot(h.hgl_x, h.egl, '--s', 'Color', c_merah, 'LineWidth', 1.7, 'MarkerSize', 5.5, 'MarkerFaceColor', [1 1 1]);
    grid on;
    xlabel('Jarak Jalur Pipa x (m)');
    ylabel('Tinggi Tekan / Energi (m)');
    title(sprintf('%s (Q = %.0f m^3/h)', label_skenario{i}, h.Q_m3h));
    legend('HGL (x)', 'EGL (x)', 'Location', 'best');
end
terapkan_gaya_cetak(fig2);

fig3 = figure('Name', 'Gambar 3 - Sensitivitas Rasio Diameter Venturi Beta', 'Color', 'w', 'Position', [140, 110, 1100, 390]);

subplot(1, 3, 1);
plot(beta_vec, sens_v2, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
plot(beta_titik, titik_v2, 'o', 'Color', c_merah, 'MarkerSize', 6.5, 'MarkerFaceColor', c_merah);
grid on;
xlabel('Rasio Diameter \beta = d/D');
ylabel('Kecepatan Leher v_2 (m/s)');
title('Pengaruh \beta terhadap v_2');

subplot(1, 3, 2);
plot(beta_vec, sens_dp, '-', 'Color', c_ungu, 'LineWidth', 2.0);
hold on;
plot(beta_titik, titik_dp, 'o', 'Color', [0 0 0], 'MarkerSize', 6.5, 'MarkerFaceColor', [0 0 0]);
grid on;
xlabel('Rasio Diameter \beta = d/D');
ylabel('\Delta p Venturi (kPa)');
title('Pengaruh \beta terhadap \Delta p');

subplot(1, 3, 3);
plot(beta_vec, sens_pleher, '-', 'Color', c_biru, 'LineWidth', 2.0);
hold on;
plot([beta_vec(1), beta_vec(end)], [cfg_sens.p_vap_kpa, cfg_sens.p_vap_kpa], '--', 'Color', c_merah, 'LineWidth', 1.7);
plot(beta_titik, titik_pleher, 'o', 'Color', c_merah, 'MarkerSize', 6.5, 'MarkerFaceColor', c_merah);
grid on;
xlabel('Rasio Diameter \beta = d/D');
ylabel('p_{leher,abs} (kPa abs)');
title('Margin Kavitasi Leher Venturi');
legend('p_{leher,abs}', 'Batas p_{uap} (12.5 kPa)', 'Titik Uji Tabel 2', 'Location', 'southeast');
terapkan_gaya_cetak(fig3);

fig4 = figure('Name', 'Gambar 4 - Perbandingan 4 Skenario dan Deteksi Kavitasi Ganda', 'Color', 'w', 'Position', [180, 130, 1080, 450]);

subplot(1, 2, 1);
b1 = bar(Q_arr, 0.55);
b1.FaceColor = [0.10 0.35 0.68];
b1.EdgeColor = [0 0 0];
b1.LineWidth = 0.9;
set(gca, 'XTickLabel', label_skenario);
xtickangle(15);
ylabel('Debit Tunak Q (m^3/h)');
title('Perbandingan Debit 4 Skenario Uji');
grid on;
for i = 1:n_sken
    text(i, Q_arr(i) + max(Q_arr) * 0.03, sprintf('%.0f', Q_arr(i)), ...
        'HorizontalAlignment', 'center', 'FontWeight', 'bold', 'FontSize', 9.5, 'Color', [0 0 0]);
end
ylim([0, max(Q_arr) * 1.16]);

subplot(1, 2, 2);
b2 = bar([pleher_arr, pt102_abs_arr], 'grouped');
b2(1).FaceColor = [0.10 0.38 0.72];
b2(1).EdgeColor = [0 0 0];
b2(1).LineWidth = 0.9;
b2(2).FaceColor = [0.82 0.42 0.04];
b2(2).EdgeColor = [0 0 0];
b2(2).LineWidth = 0.9;
hold on;
plot(1:n_sken, pvap_arr, '--o', 'Color', c_merah, 'LineWidth', 2.0, 'MarkerFaceColor', c_merah, 'MarkerSize', 6.5);
set(gca, 'XTickLabel', label_skenario, 'YScale', 'log');
xtickangle(15);
ylabel('Tekanan Absolut (kPa abs, skala log)');
title('Pemeriksaan Kavitasi Ganda vs p_{uap}');
legend('p_{leher,abs} (Venturi)', 'p_{PT-102,abs} (Puncak Arm)', 'Batas p_{uap}', 'Location', 'best');
grid on;
terapkan_gaya_cetak(fig4);

out_dir = 'output_fig';
if ~exist(out_dir, 'dir')
    mkdir(out_dir);
end

daftar_fig = [fig1, fig2, fig3, fig4];
nama_file = { ...
    'gambar1_validasi_transien', ...
    'gambar2_profil_hgl_egl', ...
    'gambar3_sensitivitas_beta', ...
    'gambar4_kavitasi_4_skenario'};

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

writetable(tabel_skenario, fullfile(csv_dir, 'matlab_4_skenario.csv'));

tabel_transien = struct2table(tr);
writetable(tabel_transien, fullfile(csv_dir, 'matlab_transien_rk4.csv'));

tabel_sens = table( ...
    beta_vec(:), sens_v2(:), sens_dp(:), sens_pleher(:), ...
    'VariableNames', {'beta', 'v2_ms', 'dp_venturi_kpa', 'p_leher_abs_kpa'});
writetable(tabel_sens, fullfile(csv_dir, 'matlab_sensitivitas_beta.csv'));

if ada_csv
    writetable(tabel_galat, fullfile(csv_dir, 'matlab_galat_vs_python.csv'));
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
    cfg.rho = 870.0;
    cfg.nu_cst = 32.0;
    cfg.p_vap_kpa = 12.5;
    cfg.p_atm_kpa = 101.325;
    cfg.g = 9.81;

    cfg.D_tank = 24.0;
    cfg.H_tank_max = 20.0;
    cfg.h1_init = 14.5;
    cfg.A_tanker = 2250.0;
    cfg.H_tanker_max = 20.0;
    cfg.h2_init = 8.5;

    cfg.D_pipe = 0.60;
    cfg.beta = 0.60;
    cfg.C_d = 0.985;
    cfg.L_pipe = 100.0;
    cfg.eps_mm = 0.045;
    cfg.z_arm_apex = 15.0;
    cfg.z_tanker_inlet = 12.0;
    cfg.arm_angle_deg = 72.0;

    cfg.pump_speed_pct = 65.0;
    cfg.H_pump_rated = 85.0;
    cfg.Q_pump_rated_m3h = 3800.0;
    cfg.valve_open_pct = 85.0;
    cfg.tau_inertial = 2.4;

    if strcmp(nama_preset, 'venturi_cavitation')
        cfg.p_vap_kpa = 18.0;
        cfg.beta = 0.38;
        cfg.C_d = 0.980;
        cfg.pump_speed_pct = 105.0;
        cfg.valve_open_pct = 100.0;
        cfg.arm_angle_deg = 74.0;
        cfg.tau_inertial = 1.8;
    elseif strcmp(nama_preset, 'arm_apex')
        cfg.p_vap_kpa = 24.0;
        cfg.pump_speed_pct = 48.0;
        cfg.valve_open_pct = 60.0;
        cfg.arm_angle_deg = 86.0;
        cfg.tau_inertial = 2.0;
    elseif strcmp(nama_preset, 'heavy_crude')
        cfg.rho = 945.0;
        cfg.nu_cst = 180.0;
        cfg.p_vap_kpa = 8.0;
        cfg.pump_speed_pct = 78.0;
        cfg.valve_open_pct = 90.0;
        cfg.tau_inertial = 2.6;
    end
end

function cfg = ekstrak_config_dari_csv(data_csv, base_cfg)
    cfg = base_cfg;
    Q_m3s = data_csv.Q_m3h / 3600.0;
    mask = (Q_m3s > 0.01) & (data_csv.v_pipe_ms > 0.01) & (data_csv.v_throat_ms > 0.01) & (data_csv.Re > 10.0);

    cfg.h1_init = round(data_csv.tank1_pct(1) / 100.0 * cfg.H_tank_max, 2);
    cfg.h2_init = round(data_csv.tanker_pct(1) / 100.0 * cfg.H_tanker_max, 2);

    if any(mask)
        cfg.rho = round(median(data_csv.m_dot_kgs(mask) ./ Q_m3s(mask)));
        cfg.beta = round(median(sqrt(data_csv.v_pipe_ms(mask) ./ data_csv.v_throat_ms(mask))), 2);
        cfg.D_pipe = round(median(sqrt(4.0 * (Q_m3s(mask) ./ data_csv.v_pipe_ms(mask)) / pi)), 2);
        cfg.nu_cst = round(median((data_csv.v_pipe_ms(mask) * cfg.D_pipe) ./ data_csv.Re(mask) * 1e6), 1);
    end

    Q_rated = cfg.Q_pump_rated_m3h / 3600.0;
    H_shutoff = median(data_csv.H_pump_m + 0.30 * cfg.H_pump_rated * (Q_m3s / Q_rated).^2);
    cfg.pump_speed_pct = round(sqrt(max(0.0, H_shutoff) / cfg.H_pump_rated) * 100.0);

    A_throat = 0.25 * pi * (cfg.beta * cfg.D_pipe)^2;
    E_vel = 1.0 / sqrt(max(1e-6, 1.0 - cfg.beta^4));
    m_dp = mask & (data_csv.dp_venturi_kpa > 1.0);
    if any(m_dp)
        dp_pa = data_csv.dp_venturi_kpa(m_dp) * 1000.0;
        cfg.C_d = round(median(Q_m3s(m_dp) ./ (A_throat * E_vel * sqrt(2.0 * dp_pa / cfg.rho))), 3);
    end

    dp_elev_pa = (data_csv.p_pt101_barg(1) - data_csv.p_pt102_barg(1)) * 1e5;
    z_apex_est = 2.2 + dp_elev_pa / (cfg.rho * cfg.g);
    sin_arm = max(-1.0, min(1.0, (z_apex_est / cfg.z_arm_apex) * sin(deg2rad(72.0))));
    cfg.arm_angle_deg = round(rad2deg(asin(sin_arm)));

    m_hl = mask & (data_csv.hL_total_m > 1.0);
    if any(m_hl)
        v_hl = data_csv.v_pipe_ms(m_hl);
        Re_hl = data_csv.Re(m_hl);
        fD_hl = zeros(size(Re_hl));
        for k = 1:numel(Re_hl)
            fD_hl(k) = faktor_gesek(cfg, Re_hl(k));
        end
        vh_hl = (v_hl.^2) / (2.0 * cfg.g);
        hL_pipe_hl = fD_hl .* (cfg.L_pipe / cfg.D_pipe) .* vh_hl;
        hL_vent_hl = 0.10 * (data_csv.dp_venturi_kpa(m_hl) * 1000.0) / (cfg.rho * cfg.g);
        K_val_hl = (data_csv.hL_total_m(m_hl) - hL_pipe_hl - hL_vent_hl - 2.8 * vh_hl) ./ max(1e-6, vh_hl);
        K_val_pos = K_val_hl(K_val_hl > 0.01);
        if ~isempty(K_val_pos)
            cfg.valve_open_pct = round((0.25 / median(K_val_pos))^(1.0 / 3.0) * 100.0);
        end
    end

    Q_max = max(data_csv.Q_m3h);
    if Q_max > 10.0
        m_tau = (data_csv.Q_m3h > 0.15 * Q_max) & (data_csv.Q_m3h < 0.85 * Q_max) & (data_csv.t > 0.05);
        if any(m_tau)
            cfg.tau_inertial = round(median(-data_csv.t(m_tau) ./ log(1.0 - data_csv.Q_m3h(m_tau) / Q_max)), 1);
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

function fD = faktor_gesek(cfg, Re)
    if Re < 1.0
        fD = 0.0;
    elseif Re < 2300.0
        fD = 64.0 / Re;
    else
        rel_rough = (cfg.eps_mm / 1000.0) / cfg.D_pipe;
        denom = log10(rel_rough / 3.7 + 5.74 / (Re^0.9));
        fD = 0.25 / max(1e-6, denom^2);
    end
end

function Q_ss = cari_debit_tunak(cfg, h1, h2)
    sp = cfg.pump_speed_pct / 100.0;
    uv = cfg.valve_open_pct / 100.0;
    if sp <= 0.005 || uv <= 0.005
        Q_ss = 0.0;
        return;
    end

    A_pipe = 0.25 * pi * cfg.D_pipe^2;
    mu = cfg.rho * cfg.nu_cst * 1e-6;
    Q_rated = cfg.Q_pump_rated_m3h / 3600.0;
    H_shutoff = cfg.H_pump_rated * sp^2;
    H_stat = max(0.0, max(cfg.z_tanker_inlet, h2) - h1);

    if H_shutoff <= H_stat
        Q_ss = 0.0;
        return;
    end

    K_valve = 0.25 / max(1e-4, uv^3);
    K_fit = 2.8 + 0.10 * (1.0 - cfg.beta^4) / max(0.05, cfg.beta^4);

    lo = 0.0;
    hi = Q_rated * max(1.0, sp) * 1.45;
    for k = 1:36
        mid = 0.5 * (lo + hi);
        v = mid / A_pipe;
        Re = (cfg.rho * v * cfg.D_pipe) / max(1e-9, mu);
        fD = faktor_gesek(cfg, Re);
        vh = v^2 / (2.0 * cfg.g);
        H_sys = H_stat + (fD * (cfg.L_pipe / cfg.D_pipe) + K_valve + K_fit) * vh;
        H_p = H_shutoff - 0.30 * cfg.H_pump_rated * ((mid / max(1e-4, Q_rated))^2);
        if H_p - H_sys > 0.0
            lo = mid;
        else
            hi = mid;
        end
    end
    Q_ss = 0.5 * (lo + hi);
end

function dydt = turunan_state(y, cfg)
    A_tank1 = 0.25 * pi * cfg.D_tank^2;
    Q = max(0.0, y(1));
    h1 = y(2);
    h2 = y(3);

    Q_target = cari_debit_tunak(cfg, h1, h2);
    if h1 <= 0.40 || h2 >= cfg.H_tanker_max - 0.15
        Q_target = 0.0;
    end

    tau = max(0.25, cfg.tau_inertial);
    dQ_dt = (Q_target - Q) / tau;
    dh1_dt = -Q / A_tank1;
    dh2_dt = Q / cfg.A_tanker;
    if h1 <= 0.40 && Q > 0.0
        dh1_dt = 0.0;
    end
    if h2 >= cfg.H_tanker_max && Q > 0.0
        dh2_dt = 0.0;
    end

    dydt = [dQ_dt; dh1_dt; dh2_dt];
end

function out = simulasi_transien_rk4(cfg, t_end, dt)
    t_vec = (0:dt:t_end).';
    N = numel(t_vec);

    out.t = t_vec;
    out.Q_m3h = zeros(N, 1);
    out.Q_target_m3h = zeros(N, 1);
    out.v_pipe = zeros(N, 1);
    out.v_throat = zeros(N, 1);
    out.p_pt101_barg = zeros(N, 1);
    out.p_pt102_barg = zeros(N, 1);
    out.dp_venturi_kpa = zeros(N, 1);
    out.p_throat_abs_kpa = zeros(N, 1);
    out.tank1_pct = zeros(N, 1);
    out.tanker_pct = zeros(N, 1);

    y = [0.0; cfg.h1_init; cfg.h2_init];

    for i = 1:N
        Q_tgt = cari_debit_tunak(cfg, y(2), y(3));
        if i == 1
            dQ_now = 0.0;
        else
            dy_now = turunan_state(y, cfg);
            dQ_now = dy_now(1);
        end

        h = hitung_hidrolika(cfg, y(1), y(2), y(3), dQ_now);
        out.Q_m3h(i) = h.Q_m3h;
        out.Q_target_m3h(i) = Q_tgt * 3600.0;
        out.v_pipe(i) = h.v_pipe;
        out.v_throat(i) = h.v_throat;
        out.p_pt101_barg(i) = h.p_pt101_barg;
        out.p_pt102_barg(i) = h.p_pt102_barg;
        out.dp_venturi_kpa(i) = h.dp_venturi_kpa;
        out.p_throat_abs_kpa(i) = h.p_throat_abs_kpa;
        out.tank1_pct(i) = h.tank1_pct;
        out.tanker_pct(i) = h.tanker_pct;

        if i < N
            k1 = turunan_state(y, cfg);
            k2 = turunan_state(y + 0.5 * dt * k1, cfg);
            k3 = turunan_state(y + 0.5 * dt * k2, cfg);
            k4 = turunan_state(y + dt * k3, cfg);
            y = y + (dt / 6.0) * (k1 + 2.0 * k2 + 2.0 * k3 + k4);
            y(1) = max(0.0, y(1));
            y(2) = max(0.40, y(2));
            y(3) = min(cfg.H_tanker_max, y(3));
        end
    end
end

function h = hitung_hidrolika(cfg, Q_m3s, h1, h2, dQ_dt)
    A_pipe = 0.25 * pi * cfg.D_pipe^2;
    A_throat = 0.25 * pi * (cfg.beta * cfg.D_pipe)^2;
    E_vel = 1.0 / sqrt(max(1e-6, 1.0 - cfg.beta^4));
    mu = cfg.rho * cfg.nu_cst * 1e-6;
    rho_g = cfg.rho * cfg.g;
    p_atm_pa = cfg.p_atm_kpa * 1000.0;
    p_vap_pa = cfg.p_vap_kpa * 1000.0;

    Q_m3s = max(0.0, Q_m3s);
    h.Q_m3h = Q_m3s * 3600.0;
    h.v_pipe = Q_m3s / A_pipe;
    h.v_throat = Q_m3s / A_throat;
    h.Re = (cfg.rho * h.v_pipe * cfg.D_pipe) / max(1e-9, mu);
    fD = faktor_gesek(cfg, h.Re);

    denom_v = cfg.C_d * A_throat * E_vel;
    dp_pa = 0.5 * cfg.rho * ((Q_m3s / max(1e-9, denom_v))^2);
    h.dp_venturi_kpa = dp_pa / 1000.0;

    vh = h.v_pipe^2 / (2.0 * cfg.g);
    vh_th = h.v_throat^2 / (2.0 * cfg.g);
    hL_pipe = fD * (cfg.L_pipe / cfg.D_pipe) * vh;
    vf = max(0.02, cfg.valve_open_pct / 100.0);
    hL_valve = (0.25 / vf^3) * vh;
    hL_vent = 0.10 * dp_pa / rho_g;

    dv_dt = dQ_dt / A_pipe;
    dp_surge = max(-1.2e5, min(5.5e5, -cfg.rho * (cfg.L_pipe * 0.45) * dv_dt));

    sp = cfg.pump_speed_pct / 100.0;
    Q_rated = cfg.Q_pump_rated_m3h / 3600.0;
    if sp > 0.01
        Hp = max(0.0, cfg.H_pump_rated * sp^2 - 0.30 * cfg.H_pump_rated * ((Q_m3s / max(1e-4, Q_rated))^2));
    else
        Hp = 0.0;
    end

    p_suct = max(0.0, rho_g * (h1 - 2.0));
    p_disc = p_suct + rho_g * Hp;
    p_pt101 = max(0.0, p_disc - rho_g * (0.18 * hL_pipe) + max(0.0, dp_surge));
    h.p_pt101_barg = p_pt101 / 1e5;

    p_th_g = p_pt101 - dp_pa;
    p_th_abs = max(1000.0, p_th_g + p_atm_pa);
    h.p_throat_abs_kpa = p_th_abs / 1000.0;
    h.venturi_cavitation_risk = p_th_abs <= p_vap_pa;

    ang_fac = sin(deg2rad(cfg.arm_angle_deg)) / sin(deg2rad(72.0));
    z_apex = min(23.5, max(cfg.z_tanker_inlet + 1.0, cfg.z_arm_apex * ang_fac));
    p_hilir = max(0.0, p_pt101 - rho_g * (hL_vent + hL_valve + 0.55 * hL_pipe));
    p_pt102_g = p_hilir - rho_g * (z_apex - 2.2);
    p_pt102_abs = max(1000.0, p_pt102_g + p_atm_pa);
    h.p_pt102_barg = max(0.0, p_pt102_g) / 1e5;
    h.p_pt102_bara = p_pt102_abs / 1e5;
    h.arm_cavitation_risk = p_pt102_abs <= p_vap_pa;

    h.tank1_pct = (h1 / cfg.H_tank_max) * 100.0;
    h.tanker_pct = (h2 / cfg.H_tanker_max) * 100.0;

    z_disc = max(cfg.z_tanker_inlet, h2);
    h.hgl_x = [0.0, 0.15, 0.28, 0.35, 0.75, 1.0] * cfg.L_pipe;
    h.hgl = [ ...
        h1, ...
        p_disc / rho_g + 2.0, ...
        p_pt101 / rho_g + 2.2, ...
        max(0.0, p_th_g / rho_g + 2.2), ...
        max(z_apex - 8.0, p_pt102_g / rho_g + z_apex), ...
        z_disc];
    h.egl = h.hgl + [0.0, vh, vh, vh_th, vh, vh];
end