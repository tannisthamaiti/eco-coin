import React, { useMemo, useState } from 'react';
import { View, StyleSheet, TouchableOpacity, TextInput, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { INDIA_STATES_DISTRICTS } from '@repo/shared';
import { Text } from './Text';
import { colors, theme } from '../styles/theme';

/**
 * Pick districts, grouped by state.
 *
 * Replaces a comma-separated text box, which asked an administrator to spell
 * 722 district names from memory and silently produced an event nobody could
 * join if they got one wrong.
 *
 * States collapse by default -- 35 states and 722 districts is far too much to
 * scroll -- and the search box filters across every state at once for when the
 * district name is already known. Chosen districts are listed above the list
 * so the selection stays visible while browsing elsewhere.
 */
export function DistrictPicker({
  value,
  onChange,
}: {
  value: string[];
  onChange: (next: string[]) => void;
}) {
  const [search, setSearch] = useState('');
  const [openState, setOpenState] = useState<string | null>(null);
  const selected = Array.isArray(value) ? value : [];

  const query = search.trim().toLowerCase();

  // While searching, show only the states with a matching district, and only
  // the matches within them -- otherwise the result is still 722 rows.
  const visible = useMemo(() => {
    if (!query) return INDIA_STATES_DISTRICTS;
    return INDIA_STATES_DISTRICTS.map((s) => ({
      state: s.state,
      districts: s.districts.filter((d) => d.toLowerCase().includes(query)),
    })).filter((s) => s.districts.length > 0);
  }, [query]);

  const toggle = (district: string) => {
    onChange(
      selected.includes(district)
        ? selected.filter((d) => d !== district)
        : [...selected, district],
    );
  };

  return (
    <View>
      {/* WHAT IS CHOSEN -- kept at the top so it stays visible while browsing */}
      {selected.length > 0 && (
        <View style={styles.chips}>
          {selected.map((d) => (
            <TouchableOpacity key={d} style={styles.chip} onPress={() => toggle(d)}>
              <Text variant="small" color="white">{d}</Text>
              <Ionicons name="close" size={14} color={colors.white} style={{ marginLeft: 6 }} />
            </TouchableOpacity>
          ))}
          <TouchableOpacity style={styles.clearAll} onPress={() => onChange([])}>
            <Text variant="small" color="textSecondary">Clear all</Text>
          </TouchableOpacity>
        </View>
      )}

      <View style={styles.searchRow}>
        <Ionicons name="search" size={18} color={colors.textSecondary} />
        <TextInput
          style={styles.searchInput}
          placeholder="Search any district"
          placeholderTextColor={colors.textSecondary}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="words"
          autoCorrect={false}
        />
        {search.length > 0 && (
          <TouchableOpacity onPress={() => setSearch('')}>
            <Ionicons name="close-circle" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      <ScrollView style={styles.list} nestedScrollEnabled>
        {visible.length === 0 && (
          <Text variant="small" color="textSecondary" style={{ padding: theme.spacing.md }}>
            No district matches “{search}”.
          </Text>
        )}

        {visible.map((s) => {
          // A search result is expanded already; otherwise the state is a header
          // you tap to open.
          const expanded = !!query || openState === s.state;
          const chosenHere = s.districts.filter((d) => selected.includes(d)).length;

          return (
            <View key={s.state}>
              <TouchableOpacity
                style={styles.stateRow}
                onPress={() => setOpenState(expanded && !query ? null : s.state)}
              >
                <Ionicons
                  name={expanded ? 'chevron-down' : 'chevron-forward'}
                  size={16}
                  color={colors.textSecondary}
                />
                <Text variant="paragraph" color="text" style={styles.stateName}>
                  {s.state}
                </Text>
                {chosenHere > 0 && (
                  <View style={styles.count}>
                    <Text variant="small" color="white">{chosenHere}</Text>
                  </View>
                )}
              </TouchableOpacity>

              {expanded &&
                s.districts.map((d) => {
                  const on = selected.includes(d);
                  return (
                    <TouchableOpacity key={d} style={styles.districtRow} onPress={() => toggle(d)}>
                      {/* A tick as well as colour, never colour alone. */}
                      <Ionicons
                        name={on ? 'checkbox' : 'square-outline'}
                        size={20}
                        color={on ? colors.primary : colors.textSecondary}
                      />
                      <Text variant="paragraph" color={on ? 'primary' : 'text'} style={styles.districtName}>
                        {d}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
            </View>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: theme.spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.primary,
    borderRadius: 14,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  clearAll: { justifyContent: 'center', paddingHorizontal: 8, paddingVertical: 5 },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    paddingHorizontal: theme.spacing.md,
    backgroundColor: colors.white,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 16, color: colors.text },
  list: {
    maxHeight: 320,
    marginTop: 8,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: theme.borderRadius.md,
    backgroundColor: colors.white,
  },
  stateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 12,
    paddingHorizontal: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  stateName: { flex: 1, fontWeight: '600' },
  count: {
    backgroundColor: colors.primary,
    borderRadius: 10,
    minWidth: 20,
    paddingHorizontal: 6,
    paddingVertical: 1,
    alignItems: 'center',
  },
  districtRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 10,
    paddingLeft: theme.spacing.lg + 8,
    paddingRight: theme.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  districtName: { flex: 1 },
});
